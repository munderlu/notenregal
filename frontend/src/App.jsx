import './App.css'
import Header from './components/Header'
import Start from './components/Start'
import Songs from './components/Songs'
import Sammlungen from './components/Sammlungen'
import SongDetails from './components/SongDetails'
import SammlungDetails from './components/SammlungDetails'
import Setlisten from './components/Setlisten'
import SetlistDetails from './components/SetlistDetails'
import Login from './components/Login'
import OfflineQueueStatus from './components/OfflineQueueStatus'
import OfflinePdfViewer from './components/OfflinePdfViewer'
import { AppContext, AppProvider } from './components/AppContext'
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation, useParams } from 'react-router-dom'
import { useContext } from 'react'

import NotenViewer from './components/NotenViewer'
import Freigaben, { PublicFreigabe } from './components/Freigaben'

function PublicFreigabeRoute() {
    const { link } = useParams()
    return <PublicFreigabe link={link} />
}

function GeschuetzterBereich() {
    const { angemeldet } = useContext(AppContext)
    const location = useLocation()

    // Solange /api/auth/ich noch läuft, nichts anzeigen (kein Aufblitzen von /login).
    if (angemeldet === null) return null

    if (!angemeldet) {
        return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />
    }

    return (
        <>
            <Header />
            <main className="page">
                <Outlet />
            </main>
        </>
    )
}

function App() {
    return (
        <AppProvider>
            <BrowserRouter>
                <Routes>
                    <Route path="/login" element={<Login />} />
                    <Route path="/freigabe/:link" element={<PublicFreigabeRoute />} />
                    <Route element={<GeschuetzterBereich />}>
                        <Route path="/" element={<Start />} />
                        <Route path="/songs" element={<Songs />} />
                        <Route path="/sammlungen" element={<Sammlungen />} />
                        <Route path="/songs/:song_id" element={<SongDetails />} />
                        <Route path="/songs/:song_id/noten/:noten_id" element={<NotenViewer />} />
                        <Route path="/sammlungen/:sammlung_id" element={<SammlungDetails />} />
                        <Route path="/setlisten" element={<Setlisten />} />
                        <Route path="/setlisten/:setlist_id" element={<SetlistDetails />} />
                        <Route path="/setlisten/:setlist_id/spielen/:position" element={<NotenViewer />} />
                        <Route path="/offline" element={<OfflineQueueStatus />} />
                        <Route path="/offline/pdf/:operationId" element={<OfflinePdfViewer />} />
                        <Route path="/freigaben" element={<Freigaben />} />
                    </Route>
                </Routes>
            </BrowserRouter>
        </AppProvider>
    )
}

export default App
