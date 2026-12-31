// src/feature/auth/vistas/recuperar.js
// Vista Recuperar Contraseña

import { wiSpin } from '@widev/spin.js';
import { Mensaje } from '@widev/mensajes.js';
import { loadAuth } from '@servicios/firebase.js';
import { TXT } from '../mensajes.js';
import { authHeaderHtml, campo, mapearErrorAuth } from './login.js';

export const tplRestablecer = () => `
  ${authHeaderHtml(TXT.recuperar_titulo, TXT.recuperar_sub)}
  ${campo('envelope', 'email', 'recEmail', TXT.correo_ph, false, 'full', { name: 'email', ac: 'email', inputmode: 'email' })}
  <button type="button" id="Recuperar" class="wilg_btn">
    <i class="fa-solid fa-paper-plane" aria-hidden="true"></i> ${TXT.btn_recuperar}
  </button>
  <div class="wilg_links_col">
    <span class="wilg_log wilg_foot_back"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> ${TXT.volver_login}</span>
  </div>`;

export const enviarEnlaceRecuperacion = async (btn) => {
  const email = document.getElementById('recEmail')?.value.trim() || '';
  if (!email) return;

  wiSpin(btn, true, TXT.sending_link);
  try {
    const { auth, hasFirebaseConfig, sendPasswordResetEmail } = await loadAuth();
    if (!hasFirebaseConfig()) return Mensaje(TXT.err_config, 'error');

    await sendPasswordResetEmail(auth, email);
    Mensaje(`${TXT.reset_sent} ${email}!`, 'success');
  } catch (e) {
    console.error('[auth recuperar]', e);
    Mensaje(mapearErrorAuth(e), 'error');
  } finally {
    wiSpin(btn, false);
  }
};
