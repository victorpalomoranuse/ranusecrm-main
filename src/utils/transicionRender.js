import { Euler, MathUtils, Matrix4, Vector3 } from 'three';

const suaviza = t => t * t * (3 - 2 * t);
const arriba = new Vector3(0, 1, 0);

export function transicionRender(camara, posicionFinal, objetivoFinal, fovFinal) {
  const inicio = camara.position.clone();
  const control = inicio.clone().lerp(posicionFinal, 0.62);
  control.y = Math.max(inicio.y, posicionFinal.y) + Math.min(inicio.distanceTo(posicionFinal) * 0.1, 2);

  const giroInicial = new Euler().setFromQuaternion(camara.quaternion, 'YXZ');
  const giroFinal = new Euler().setFromRotationMatrix(
    new Matrix4().lookAt(posicionFinal, objetivoFinal, arriba),
    'YXZ',
  );
  const giro = MathUtils.euclideanModulo(giroFinal.y - giroInicial.y + Math.PI, 2 * Math.PI) - Math.PI;
  const fovInicial = camara.fov;

  return {
    duracion: MathUtils.clamp(1050 + Math.abs(giro) * 230 + inicio.distanceTo(posicionFinal) * 13, 1350, 2350),
    aplica(k) {
      const t = suaviza(k);
      camara.position.copy(inicio).multiplyScalar((1 - t) ** 2)
        .addScaledVector(control, 2 * t * (1 - t)).addScaledVector(posicionFinal, t ** 2);
      camara.rotation.set(
        MathUtils.lerp(giroInicial.x, giroFinal.x, t),
        giroInicial.y + giro * suaviza(MathUtils.clamp((k - 0.1) / 0.82, 0, 1)),
        MathUtils.lerp(giroInicial.z, 0, t),
        'YXZ',
      );
      camara.fov = MathUtils.lerp(fovInicial, fovFinal, t);
      camara.updateProjectionMatrix();
    },
  };
}
