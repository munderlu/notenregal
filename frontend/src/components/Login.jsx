import { useContext, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AppContext } from './AppContext';
import { login } from '../helper/api';

export default function Login() {
    const { angemeldet, setAngemeldet } = useContext(AppContext);
    const [passwort, setPasswort] = useState('');
    const [fehler, setFehler] = useState(null);
    const [laedt, setLaedt] = useState(false);
    const navigate = useNavigate();
    const location = useLocation();

    const ziel = location.state?.from || '/';

    if (angemeldet === true) {
        return <Navigate to={ziel} replace />;
    }

    async function handleSubmit(event) {
        event.preventDefault();
        setFehler(null);
        setLaedt(true);

        try {
            await login(passwort);
            localStorage.setItem('notenregal:offline-authorized', '1');
            setAngemeldet(true);
            navigate(ziel, { replace: true });
        } catch (err) {
            setFehler(err.message || 'Anmeldung fehlgeschlagen.');
            setPasswort('');
        } finally {
            setLaedt(false);
        }
    }

    return (
        <div className="login-page">
            <div className="login-card">
                <div className="login-card__brand">
                    <span className="brand__icon" aria-hidden="true">𝄞</span>
                    <h1>Notenregal</h1>
                </div>

                <form onSubmit={handleSubmit} className="login-form">
                    <div className="login-form__field">
                        <label htmlFor="login-passwort">Passwort</label>
                        <input
                            id="login-passwort"
                            type="password"
                            value={passwort}
                            onChange={(e) => setPasswort(e.target.value)}
                            autoComplete="current-password"
                            autoFocus
                            required
                        />
                    </div>

                    {fehler && <p className="alert" role="alert">{fehler}</p>}

                    <button type="submit" className="btn btn--primary" disabled={laedt}>
                        {laedt ? 'Wird geprüft…' : 'Anmelden'}
                    </button>
                </form>
            </div>
        </div>
    );
}
