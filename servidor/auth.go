package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

// Servicio de cuentas compatible con lo que usa supabase-js (GoTrue):
// /auth/v1/token (password y refresh_token), /user, /logout, /health.
// Las contraseñas se comparan con el hash bcrypt copiado de la nube, así que
// se entra con el MISMO correo/usuario y contraseña, sin internet.

const accessTTL = time.Hour

// Sin internet se puede entrar hasta 7 días desde la última vez que esta computadora se puso al día
// con la nube. Después hay que conectarla un momento: así llegan los cambios de usuarios (cuentas
// desactivadas, contraseñas nuevas) antes de seguir trabajando.
const limiteSinInternet = 7 * 24 * time.Hour

const msgLimiteSinInternet = "Esta computadora lleva más de 7 días sin conectarse a internet. Conéctela a internet un momento " +
	"para que se ponga al día (así se aplican los cambios de usuarios y contraseñas) y vuelva a entrar. Lo vendido no se pierde."

// sinInternetVencido: true si la computadora ya se puso al día alguna vez y de eso hace más del límite.
func sinInternetVencido(ctx context.Context, pool *pgxpool.Pool) bool {
	var ok *time.Time
	if err := pool.QueryRow(ctx, "select ultimo_ok from local_srv.sync_estado").Scan(&ok); err != nil || ok == nil {
		return false
	}
	return time.Since(*ok) > limiteSinInternet
}

type authService struct {
	pool   *pgxpool.Pool
	secret []byte
	dummy  []byte // hash bcrypt de relleno (usuario inexistente)
}

func newAuthService(pool *pgxpool.Pool, secret []byte) *authService {
	d, _ := bcrypt.GenerateFromPassword([]byte(randHex(16)), 10)
	return &authService{pool: pool, secret: secret, dummy: d}
}

func b64(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func signJWT(secret []byte, claims map[string]any) string {
	h := b64([]byte(`{"alg":"HS256","typ":"JWT"}`))
	p, _ := json.Marshal(claims)
	msg := h + "." + b64(p)
	m := hmac.New(sha256.New, secret)
	m.Write([]byte(msg))
	return msg + "." + b64(m.Sum(nil))
}

func verifyJWT(secret []byte, tok string) (map[string]any, error) {
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		return nil, errors.New("token mal formado")
	}
	m := hmac.New(sha256.New, secret)
	m.Write([]byte(parts[0] + "." + parts[1]))
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || !hmac.Equal(sig, m.Sum(nil)) {
		return nil, errors.New("firma inválida")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, err
	}
	var claims map[string]any
	if err := json.Unmarshal(raw, &claims); err != nil {
		return nil, err
	}
	if exp, ok := claims["exp"].(float64); ok && time.Now().Unix() > int64(exp) {
		return nil, errors.New("token vencido")
	}
	return claims, nil
}

func anonKey(secret []byte) string {
	return signJWT(secret, map[string]any{"role": "anon", "iss": "montemart-local", "iat": 1797000000, "exp": 4102444800})
}

func sha(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }

type dbUser struct {
	ID        string
	Email     string
	Hash      *string
	Meta      map[string]any
	Banned    *time.Time
	CreatedAt time.Time
}

func (a *authService) userBy(ctx context.Context, where string, arg any) (*dbUser, error) {
	u := &dbUser{}
	err := a.pool.QueryRow(ctx, `select id::text, coalesce(email,''), encrypted_password, coalesce(raw_user_meta_data,'{}'::jsonb),
	  banned_until, coalesce(created_at, now()) from auth.users where `+where, arg).
		Scan(&u.ID, &u.Email, &u.Hash, &u.Meta, &u.Banned, &u.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return u, err
}

func (u *dbUser) json() map[string]any {
	ts := u.CreatedAt.UTC().Format(time.RFC3339)
	return map[string]any{
		"id": u.ID, "aud": "authenticated", "role": "authenticated", "email": u.Email, "phone": "",
		"email_confirmed_at": ts, "confirmed_at": ts, "last_sign_in_at": time.Now().UTC().Format(time.RFC3339),
		"app_metadata":  map[string]any{"provider": "email", "providers": []string{"email"}},
		"user_metadata": u.Meta, "identities": []any{}, "created_at": ts, "updated_at": ts, "is_anonymous": false,
	}
}

func (a *authService) session(u *dbUser, sessionID, refresh string) map[string]any {
	now := time.Now()
	exp := now.Add(accessTTL)
	tok := signJWT(a.secret, map[string]any{
		"sub": u.ID, "email": u.Email, "role": "authenticated", "aud": "authenticated",
		"iat": now.Unix(), "exp": exp.Unix(), "session_id": sessionID, "iss": "montemart-local",
		"app_metadata": map[string]any{"provider": "email"}, "user_metadata": u.Meta,
	})
	return map[string]any{
		"access_token": tok, "token_type": "bearer", "expires_in": int(accessTTL.Seconds()), "expires_at": exp.Unix(),
		"refresh_token": refresh, "user": u.json(),
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func authError(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"code": status, "error_code": code, "msg": msg, "error": code, "error_description": msg})
}

func bearer(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if strings.HasPrefix(strings.ToLower(h), "bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return ""
}

// userFromRequest valida el JWT de usuario (no el anónimo).
func (a *authService) claims(r *http.Request) (map[string]any, bool) {
	c, err := verifyJWT(a.secret, bearer(r))
	if err != nil || c["role"] != "authenticated" {
		return nil, false
	}
	if _, ok := c["sub"].(string); !ok {
		return nil, false
	}
	return c, true
}

func (a *authService) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	p := strings.TrimPrefix(r.URL.Path, "/auth/v1")
	switch {
	case p == "/health" || p == "/settings":
		writeJSON(w, 200, map[string]any{"name": "MonteMart servidor local", "external": map[string]bool{"email": true}})
	case p == "/token" && r.Method == http.MethodPost:
		switch r.URL.Query().Get("grant_type") {
		case "password":
			a.password(ctx, w, r)
		case "refresh_token":
			a.refresh(ctx, w, r)
		default:
			authError(w, 400, "unsupported_grant_type", "Tipo de acceso no admitido")
		}
	case p == "/user" && r.Method == http.MethodGet:
		c, ok := a.claims(r)
		if !ok {
			authError(w, 401, "bad_jwt", "Sesión no válida")
			return
		}
		u, err := a.userBy(ctx, "id = $1::uuid", c["sub"])
		if err != nil || u == nil {
			authError(w, 401, "user_not_found", "Usuario no encontrado")
			return
		}
		writeJSON(w, 200, u.json())
	case p == "/user" && r.Method == http.MethodPut:
		a.updateUser(ctx, w, r)
	case p == "/logout" && r.Method == http.MethodPost:
		if c, ok := a.claims(r); ok {
			if r.URL.Query().Get("scope") == "global" {
				_, _ = a.pool.Exec(ctx, "update auth.sessions set revoked_at = now() where user_id = $1::uuid and revoked_at is null", c["sub"])
			} else if sid, _ := c["session_id"].(string); sid != "" {
				_, _ = a.pool.Exec(ctx, "update auth.sessions set revoked_at = now() where id = $1::uuid", sid)
			}
		}
		w.WriteHeader(204)
	case p == "/recover" || p == "/otp" || p == "/magiclink" || p == "/signup":
		authError(w, 400, "no_disponible", "En el servidor de la tienda no se envían correos. Pida al administrador que le asigne una contraseña.")
	default:
		authError(w, 404, "not_found", "No disponible en el servidor local")
	}
}

func (a *authService) password(ctx context.Context, w http.ResponseWriter, r *http.Request) {
	var body struct{ Email, Password string }
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		authError(w, 400, "validation_failed", "Solicitud inválida")
		return
	}
	u, err := a.userBy(ctx, "lower(email) = lower($1)", strings.TrimSpace(body.Email))
	if err != nil {
		authError(w, 500, "unexpected_failure", "Error del servidor")
		return
	}
	// Siempre se compara un hash (aunque el usuario no exista) para no revelar cuáles existen por el tiempo de respuesta.
	hash := string(a.dummy)
	if u != nil && u.Hash != nil && *u.Hash != "" {
		hash = *u.Hash
	}
	okPw := bcrypt.CompareHashAndPassword([]byte(hash), []byte(body.Password)) == nil
	if u == nil || u.Hash == nil || !okPw {
		authError(w, 400, "invalid_credentials", "Invalid login credentials")
		return
	}
	if u.Banned != nil && u.Banned.After(time.Now()) {
		authError(w, 400, "user_banned", "User is banned")
		return
	}
	if sinInternetVencido(ctx, a.pool) {
		authError(w, 400, "sin_internet_7_dias", msgLimiteSinInternet)
		return
	}
	refresh := randHex(24)
	var sid string
	if err := a.pool.QueryRow(ctx, "insert into auth.sessions(user_id, refresh_hash) values ($1::uuid, $2) returning id::text", u.ID, sha(refresh)).Scan(&sid); err != nil {
		authError(w, 500, "unexpected_failure", "Error del servidor")
		return
	}
	writeJSON(w, 200, a.session(u, sid, refresh))
}

func (a *authService) refresh(ctx context.Context, w http.ResponseWriter, r *http.Request) {
	var body struct {
		RefreshToken string `json:"refresh_token"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if sinInternetVencido(ctx, a.pool) {
		authError(w, 400, "sin_internet_7_dias", msgLimiteSinInternet)
		return
	}
	h := sha(body.RefreshToken)
	newTok := randHex(24)
	var sid, uid string
	// Rota el token. El anterior sigue valiendo 2 minutos (pestañas que renuevan a la vez).
	err := a.pool.QueryRow(ctx, `update auth.sessions set prev_hash = refresh_hash, refresh_hash = $2, rotated_at = now()
	   where id = (select id from auth.sessions where revoked_at is null
	                 and (refresh_hash = $1 or (prev_hash = $1 and rotated_at > now() - interval '2 minutes')) limit 1)
	   returning id::text, user_id::text`, h, sha(newTok)).Scan(&sid, &uid)
	if err != nil {
		authError(w, 400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found")
		return
	}
	u, err := a.userBy(ctx, "id = $1::uuid", uid)
	if err != nil || u == nil || (u.Banned != nil && u.Banned.After(time.Now())) {
		authError(w, 400, "user_not_found", "Usuario no disponible")
		return
	}
	writeJSON(w, 200, a.session(u, sid, newTok))
}

func strongPassword(p string) bool {
	if len(p) < 10 {
		return false
	}
	letter, digit := false, false
	for _, ch := range p {
		switch {
		case ch >= '0' && ch <= '9':
			digit = true
		case (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z'):
			letter = true
		}
	}
	return letter && digit
}

func (a *authService) updateUser(ctx context.Context, w http.ResponseWriter, r *http.Request) {
	c, ok := a.claims(r)
	if !ok {
		authError(w, 401, "bad_jwt", "Sesión no válida")
		return
	}
	var body struct {
		Password string         `json:"password"`
		Data     map[string]any `json:"data"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if body.Password != "" {
		if !strongPassword(body.Password) {
			authError(w, 422, "weak_password", "La contraseña debe tener mínimo 10 caracteres, con letras y números")
			return
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(body.Password), 10)
		if err != nil {
			authError(w, 500, "unexpected_failure", "Error del servidor")
			return
		}
		if _, err := a.pool.Exec(ctx, "update auth.users set encrypted_password = $2, updated_at = now() where id = $1::uuid", c["sub"], string(hash)); err != nil {
			authError(w, 500, "unexpected_failure", "Error del servidor")
			return
		}
	}
	u, err := a.userBy(ctx, "id = $1::uuid", c["sub"])
	if err != nil || u == nil {
		authError(w, 404, "user_not_found", "Usuario no encontrado")
		return
	}
	writeJSON(w, 200, u.json())
}
