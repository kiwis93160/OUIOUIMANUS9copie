/** Des notes courtes, sans fichier. Le navigateur exige un premier toucher avant tout son. */
let contexto: AudioContext | null = null;

/** Rend vrai si le son peut sortir. À appeler dans un toucher pour lever le blocage du navigateur. */
export const prepararSonido = async (): Promise<boolean> => {
  try {
    contexto ??= new AudioContext();
    if (contexto.state !== 'running') {
      /* Sans toucher préalable, `resume()` ne répond jamais : on n'attend pas plus. */
      await Promise.race([contexto.resume(), new Promise(seguir => setTimeout(seguir, 300))]);
    }
  } catch (error) {
    console.warn('[cocina] sonido no disponible', error);
  }
  return contexto?.state === 'running';
};

const tocar = (notas: number[], paso: number, dura: number) => {
  const ctx = contexto;
  if (!ctx || ctx.state !== 'running') return;
  notas.forEach((frecuencia, i) => {
    const oscilador = ctx.createOscillator();
    const volumen = ctx.createGain();
    const desde = ctx.currentTime + i * paso;
    oscilador.frequency.value = frecuencia;
    volumen.gain.setValueAtTime(0.0001, desde);
    volumen.gain.exponentialRampToValueAtTime(0.5, desde + 0.015);
    volumen.gain.exponentialRampToValueAtTime(0.0001, desde + dura);
    oscilador.connect(volumen).connect(ctx.destination);
    oscilador.start(desde);
    oscilador.stop(desde + dura + 0.02);
  });
};

/** Un ticket arrive en cuisine. */
export const sonar = () => tocar([880, 1318], 0.16, 0.32);

/** Un plat commencé vient d'être retiré : deux notes qui descendent. */
export const sonarAnulado = () => tocar([740, 440], 0.22, 0.42);

/** Une commande en ligne attend la vérification du paiement : « ding-dong » deux fois, plus grave et plus long que la cuisine. */
export const sonarPedido = () => tocar([784, 587, 784, 587], 0.34, 0.6);
