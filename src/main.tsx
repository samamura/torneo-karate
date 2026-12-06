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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Inicio />} />
        <Route path="/t/:id" element={<Panel />} />
        <Route path="/t/:id/config" element={<Configuracion />} />
        <Route path="/t/:id/llaves" element={<Llaves />} />
        <Route path="/t/:id/mesa/:tatami" element={<Mesa />} />
        <Route path="/t/:id/pantalla/:tatami" element={<Publica />} />
        <Route path="*" element={<Inicio />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
