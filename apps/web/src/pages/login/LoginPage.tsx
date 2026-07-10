import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLogin } from "../../api/auth.js";
import { ApiError } from "../../api/client.js";

export function LoginPage(): JSX.Element {
  const navigate = useNavigate();
  const login = useLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const fieldErrors = login.error instanceof ApiError ? login.error.fieldErrors() : {};
  const generalError =
    login.error instanceof ApiError && Object.keys(fieldErrors).length === 0
      ? login.error.message
      : null;

  function onSubmit(e: FormEvent): void {
    e.preventDefault();
    login.mutate(
      { email, password },
      { onSuccess: () => navigate("/dashboard", { replace: true }) },
    );
  }

  return (
    <div className="auth-shell">
      <form className="auth-card" onSubmit={onSubmit} noValidate>
        <div className="brand">
          <h1>Rudra AI</h1>
          <p>Sign in to your workspace</p>
        </div>

        {generalError && <div className="form-error">{generalError}</div>}

        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          {fieldErrors.email && <div className="error">{fieldErrors.email}</div>}
        </div>

        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {fieldErrors.password && <div className="error">{fieldErrors.password}</div>}
        </div>

        <button className="btn" type="submit" disabled={login.isPending}>
          {login.isPending ? "Signing in…" : "Sign in"}
        </button>

        <div className="switch">
          No account? <Link to="/register">Create one</Link>
        </div>
      </form>
    </div>
  );
}
