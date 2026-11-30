// =====================================================================
// Configuración de la sección Testigos (botón "Comprobación" de la app).
// Usa el MISMO proyecto de Firebase, el mismo inicio de sesión y los mismos usuarios
// que el resto de la app (../js/config.js). Los usuarios se dan de alta en Control › Usuarios.
// =====================================================================
export { FIREBASE_CONFIG, DOMINIO } from '../../js/config.js';

// Colección de Firestore donde se guarda lo que el equipo comparte por campaña de testigos
// (equivalencias, numeración y selección de fotos). Separada de "campanas" de Control.
export const COLECCION = 'testigos_campanas';
