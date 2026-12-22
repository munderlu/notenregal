import { useContext } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { AppContext } from './AppContext';
import { logout } from '../helper/api';
import { LogoutIcon } from './Icons';

export default function Header() {
    const { setAngemeldet } = useContext(AppContext);
    const navigate = useNavigate();

    async function handleLogout() {
        await logout();
        localStorage.removeItem('notenregal:offline-authorized');
        setAngemeldet(false);
        navigate('/login', { replace: true });
    }

    return (
        <header className="site-header">
            <div className="site-header__inner">
                <NavLink to="/" className="brand">
                    <span className="brand__icon" aria-hidden="true">𝄞</span>
                    <span className="brand__name">Notenregal</span>
                </NavLink>
                <div className="site-header__right">
                    <nav className="main-nav" aria-label="Hauptnavigation">
                        <ul>
                            <li><NavLink to="/songs">Songs</NavLink></li>
                            <li><NavLink to="/sammlungen">Sammlungen</NavLink></li>
                            <li><NavLink to="/setlisten">Setlisten</NavLink></li>
                            <li><NavLink to="/freigaben">Freigaben</NavLink></li>
                            <li><NavLink to="/offline">Offline</NavLink></li>
                        </ul>
                    </nav>
                    <button
                        type="button"
                        className="logout-btn"
                        onClick={handleLogout}
                        aria-label="Abmelden"
                        title="Abmelden"
                    >
                        <LogoutIcon size={16} />
                        <span className="logout-btn__label">Abmelden</span>
                    </button>
                </div>
            </div>
        </header>
    );
}
