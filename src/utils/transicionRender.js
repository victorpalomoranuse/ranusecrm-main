import { Euler, MathUtils, Vector3 } from 'three';

// Vuelo «entrar en la sala»: la cámara baja hasta ponerse detrás del punto de vista del render, girándose
// hacia donde se va a mirar, y el último tramo avanza recto hacia dentro del espacio.
const suave = t => t * t * t * (t * (t * 6 - 15) + 10);

export function transicionRender(camara, posicionFinal, objetivoFinal, fovFinal) {
  const inicio = camara.position.clone(), fovInicial = camara.fov;
  const distancia = inicio.distanceTo(posicionFinal);
  const mirada = objetivoFinal.clone().sub(posicionFinal).normalize();
  const plano = new Vector3(mirada.x, 0, mirada.z);
  if (plano.lengthSq() < 0.0001) plano.set(0, 0, -1);
  plano.normalize();

  // punto de entrada: unos metros por detrás del encuadre final y un poco más alto
  const entrada = posicionFinal.clone().addScaledVector(plano, -MathUtils.clamp(distancia * 0.28, 2.5, 6));
  entrada.y += 0.7;
  const bajada = inicio.clone().lerp(entrada, 0.45);
  bajada.y = MathUtils.lerp(inicio.y, entrada.y, 0.55);

  // se gira por ángulos (rumbo e inclinación), por el camino corto: así nunca da un cabezazo mirando al suelo
  const g0 = new Euler().setFromQuaternion(camara.quaternion, 'YXZ');
  const rumbo = Math.atan2(-mirada.x, -mirada.z), inclinacion = Math.asin(MathUtils.clamp(mirada.y, -1, 1));
  const giro = MathUtils.euclideanModulo(rumbo - g0.y + Math.PI, 2 * Math.PI) - Math.PI;

  return {
    duracion: MathUtils.clamp(1900 + distancia * 28, 2100, 3000),
    aplica(k) {
      const t = suave(k), u = 1 - t;
      camara.position.copy(inicio).multiplyScalar(u * u * u)
        .addScaledVector(bajada, 3 * u * u * t)
        .addScaledVector(entrada, 3 * u * t * t)
        .addScaledVector(posicionFinal, t * t * t);
      // el giro termina antes que el avance: al final solo se entra
      const r = suave(MathUtils.clamp(k / 0.78, 0, 1));
      // la mirada se levanta al final, cuando ya está abajo: mientras baja sigue viendo el interior
      const sube = suave(MathUtils.clamp((k - 0.42) / 0.56, 0, 1));
      camara.rotation.set(MathUtils.lerp(g0.x, inclinacion, sube), g0.y + giro * r, MathUtils.lerp(g0.z, 0, r), 'YXZ');
      camara.fov = MathUtils.lerp(fovInicial, fovFinal, t);
      camara.updateProjectionMatrix();
    },
  };
}
