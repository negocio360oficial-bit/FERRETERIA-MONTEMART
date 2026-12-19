package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"

	"golang.org/x/crypto/bcrypt"
)

// Equivalente local de la Edge Function admin-users (mismas reglas):
// la autorización la decide PostgreSQL llamando a las RPC con el token del
// administrador; aquí solo se crea la cuenta o se cambia su contraseña.

const userDomain = "usuarios.montemart.invalid"

var (
	usernameRE = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{2,29}$`)
	uuidRE     = regexp.MustCompile(`^[0-9a-fA-F-]{36}$`)
	emailRE    = regexp.MustCompile(`^\S+@\S+\.\S+$`)
)

type funciones struct {
	auth     *authService
	restBase string // http://127.0.0.1:<puerto PostgREST>
}

// rpc llama a una función de PostgREST con el token de quien llama.
func (f *funciones) rpc(ctx context.Context, token, name string, args any) (json.RawMessage, string, error) {
	body, _ := json.Marshal(args)
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, f.restBase+"/rpc/"+name, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 300 {
		var e struct{ Message string }
		_ = json.Unmarshal(data, &e)
		if e.Message == "" {
			e.Message = fmt.Sprintf("Error %d", res.StatusCode)
		}
		return nil, e.Message, nil
	}
	return data, "", nil
}

func (f *funciones) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if strings.TrimPrefix(r.URL.Path, "/functions/v1/") != "admin-users" || r.Method != http.MethodPost {
		writeJSON(w, 404, map[string]any{"ok": false, "message": "Función no disponible en el servidor local"})
		return
	}
	ctx := r.Context()
	claims, ok := f.auth.claims(r)
	if !ok {
		writeJSON(w, 401, map[string]any{"ok": false, "message": "Sesión no válida"})
		return
	}
	_ = claims
	token := bearer(r)
	var body struct {
		Action      string   `json:"action"`
		MemberID    string   `json:"member_id"`
		CompanyID   string   `json:"company_id"`
		Email       string   `json:"email"`
		FullName    string   `json:"full_name"`
		Password    string   `json:"password"`
		RoleID      string   `json:"role_id"`
		AllBranches bool     `json:"all_branches"`
		BranchIDs   []string `json:"branch_ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, 400, map[string]any{"ok": false, "message": "Solicitud inválida"})
		return
	}
	fail := func(status int, msg string) { writeJSON(w, status, map[string]any{"ok": false, "message": msg}) }
	pool := f.auth.pool

	if body.Action == "set_password" {
		if !uuidRE.MatchString(body.MemberID) {
			fail(400, "Datos inválidos")
			return
		}
		if !strongPassword(body.Password) {
			fail(400, "La contraseña debe tener mínimo 10 caracteres, con letras y números")
			return
		}
		data, msg, err := f.rpc(ctx, token, "authorize_password_change", map[string]any{"p_member_id": body.MemberID})
		if err != nil || msg != "" {
			fail(400, msg+errString(err))
			return
		}
		var res struct {
			Ok     bool   `json:"ok"`
			UserID string `json:"user_id"`
		}
		_ = json.Unmarshal(data, &res)
		if !res.Ok {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write(data)
			return
		}
		hash, _ := bcrypt.GenerateFromPassword([]byte(body.Password), 10)
		if _, err := pool.Exec(ctx, "update auth.users set encrypted_password = $2, updated_at = now() where id = $1::uuid", res.UserID, string(hash)); err != nil {
			fail(400, err.Error())
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true})
		return
	}

	email := strings.ToLower(strings.TrimSpace(body.Email))
	isUsername := strings.HasSuffix(email, "@"+userDomain)
	fullName := strings.TrimSpace(body.FullName)
	switch {
	case !uuidRE.MatchString(body.CompanyID) || !uuidRE.MatchString(body.RoleID):
		fail(400, "Datos inválidos")
		return
	case !emailRE.MatchString(email):
		fail(400, "Correo no válido")
		return
	case isUsername && !usernameRE.MatchString(email[:strings.Index(email, "@")]):
		fail(400, "Nombre de usuario no válido")
		return
	case body.Password == "":
		fail(400, "Sin internet no se envían invitaciones: asigne una contraseña inicial")
		return
	case len([]rune(fullName)) < 2:
		fail(400, "El nombre es obligatorio")
		return
	case !strongPassword(body.Password):
		fail(400, "La contraseña debe tener mínimo 10 caracteres, con letras y números")
		return
	}
	branchIDs := []string{}
	for _, b := range body.BranchIDs {
		if uuidRE.MatchString(b) {
			branchIDs = append(branchIDs, b)
		}
	}
	// Verificación previa (la definitiva la hace add_member).
	data, msg, err := f.rpc(ctx, token, "my_permissions", map[string]any{"p_company": body.CompanyID})
	if err != nil || msg != "" {
		fail(400, msg+errString(err))
		return
	}
	var perms []string
	_ = json.Unmarshal(data, &perms)
	if !contains(perms, "usuarios.administrar") {
		fail(403, "No tiene permiso para administrar usuarios")
		return
	}

	hash, _ := bcrypt.GenerateFromPassword([]byte(body.Password), 10)
	var userID string
	created := false
	var existing *string
	_ = pool.QueryRow(ctx, "select id::text from auth.users where lower(email) = $1", email).Scan(&existing)
	if existing != nil {
		var members int
		_ = pool.QueryRow(ctx, "select count(*) from public.company_members where user_id = $1::uuid", *existing).Scan(&members)
		if isUsername && members > 0 {
			fail(400, "Ese nombre de usuario ya está en uso; elija otro")
			return
		}
		userID = *existing
		if members == 0 {
			// Cuenta huérfana: se reutiliza con la contraseña y el nombre nuevos.
			_, _ = pool.Exec(ctx, "update auth.users set encrypted_password = $2, raw_user_meta_data = jsonb_build_object('full_name', $3::text), updated_at = now() where id = $1::uuid", userID, string(hash), fullName)
			_, _ = pool.Exec(ctx, "update public.profiles set full_name = $2 where id = $1::uuid", userID, fullName)
		}
	} else {
		if err := pool.QueryRow(ctx, `insert into auth.users(email, encrypted_password, raw_user_meta_data)
		    values ($1, $2, jsonb_build_object('full_name', $3::text)) returning id::text`, email, string(hash), fullName).Scan(&userID); err != nil {
			fail(400, err.Error())
			return
		}
		created = true
	}
	data, msg, err = f.rpc(ctx, token, "add_member", map[string]any{
		"p_company": body.CompanyID, "p_user": userID, "p_role_id": body.RoleID,
		"p_all_branches": body.AllBranches, "p_branch_ids": branchIDs,
	})
	var res struct {
		Ok bool `json:"ok"`
	}
	if data != nil {
		_ = json.Unmarshal(data, &res)
	}
	if err != nil || msg != "" || !res.Ok {
		if created {
			_, _ = pool.Exec(ctx, "delete from auth.users where id = $1::uuid", userID)
		}
		if data != nil && msg == "" && err == nil {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write(data)
			return
		}
		fail(400, msg+errString(err))
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(data)
}

func errString(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}
