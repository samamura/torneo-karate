import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import '@fontsource/bebas-neue/400.css'
import '@fontsource/rajdhani/500.css'
import '@fontsource/rajdhani/700.css'
import './index.css'
import Inicio from './pages/Inicio'
import Panel from './pages/Panel'
import Configuracion from './pages/Configuracion'
import Mesa from './pages/Mesa'
import Publica from './pages/Publica'
import Llaves from './pages/Llaves'
import { ConClave } from './components/Clave'
import PublicaNube from './pages/PublicaNube'
import { iniciarNube } from './nube/sync'
import { pedirPersistencia } from './logic/persistencia'

iniciarNube()
void pedirPersistencia()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Inicio />} />
        {/* La pantalla del público no pide contraseña: es solo lectura y va en el TV. */}
        <Route path="/t/:id" element={<ConClave><Panel /></ConClave>} />
        <Route path="/t/:id/config" element={<ConClave><Configuracion /></ConClave>} />
        <Route path="/t/:id/llaves" element={<ConClave><Llaves /></ConClave>} />
        <Route path="/t/:id/mesa/:tatami" element={<ConClave><Mesa /></ConClave>} />
        <Route path="/t/:id/pantalla/:tatami" element={<Publica />} />
        <Route path="/vivo/:id/:tatami" element={<PublicaNube />} />
        <Route path="*" element={<Inicio />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
