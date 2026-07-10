import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useRegister } from "../../api/auth.js";
import { ApiError } from "../../api/client.js";

export function RegisterPage(): JSX.Element {
  const navigate = useNavigate();
  const register = useRegister();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const fieldErrors = register.error instanceof ApiError ? register.error.fieldErrors() : {};
  const generalError =
    register.error instanceof ApiError && Object.keys(fieldErrors).length === 0
      ? register.error.message
      : null;

  function onSubmit(e: FormEvent): void {
    e.preventDefault();
    register.mutate(
      { email, password, name: name || undefined },
      { onSuccess: () => navigate("/dashboard", { replace: true }) },
    );
  }

  return (
    <div className="auth-shell">
      <form className="auth-card" onSubmit={onSubmit} noValidate>
        <div className="brand">
          <h1>Rudra AI</h1>
          <p>Create your account</p>
        </div>

        {generalError && <div className="form-error">{generalError}</div>}

        <div className="field">
          <label htmlFor="name">Name</label>
          <input
            id="name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {fieldErrors.name && <div className="error">{fieldErrors.name}</div>}
        </div>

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
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {fieldErrors.password ? (
            <div className="error">{fieldErrors.password}</div>
          ) : (
            <div className="error" style={{ color: "var(--muted)" }}>
              At least 12 characters.
            </div>
          )}
        </div>

        <button className="btn" type="submit" disabled={register.isPending}>
          {register.isPending ? "Creating account…" : "Create account"}
        </button>

        <div className="switch">
          Already have an account? <Link to="/login">Sign in</Link>
        </div>
      </form>
    </div>
  );
}
