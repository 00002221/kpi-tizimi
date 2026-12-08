// Yuzni telefonning o'zida tanish (face-api, TensorFlow.js).
// Modellar /public/models da (~7 MB, kerak bo'lsa yana ~5.6 MB), birinchi marta yuklanadi, keyin brauzer keshida turadi.

let ready = null

export function loadFaceModels() {
  if (!ready) {
    ready = (async () => {
      const faceapi = await import('@vladmandic/face-api')
      await faceapi.tf.ready()
      const url = `${import.meta.env.BASE_URL}models`
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(url),
        faceapi.nets.faceLandmark68Net.loadFromUri(url),
        faceapi.nets.faceRecognitionNet.loadFromUri(url),
      ])
      return faceapi
    })().catch((e) => {
      ready = null
      throw Object.assign(new Error('FACE_MODEL'), { cause: e })
    })
  }
  return ready
}

async function blobToCanvas(blob) {
  const bmp = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  canvas.getContext('2d').drawImage(bmp, 0, 0)
  bmp.close?.()
  return canvas
}

let ssdReady = null
// Aniqroq (lekin og'irroq, ~5.6 MB) detektor — faqat kichik detektor yuz topolmaganda yuklanadi
function loadSsd(faceapi) {
  if (!ssdReady) ssdReady = faceapi.nets.ssdMobilenetv1.loadFromUri(`${import.meta.env.BASE_URL}models`).catch((e) => { ssdReady = null; throw e })
  return ssdReady
}

// Rasmdagi yuzning 128 ta raqamli "izi". Yuz topilmasa — null.
// Ba'zi iPhone'larda WebGL hisob-kitobi noaniq bo'ladi va yuz topilmaydi —
// shunda oxirgi urinish sifatida protsessorda (cpu) qayta tekshiramiz.
export async function faceDescriptor(blob) {
  const faceapi = await loadFaceModels()
  const canvas = await blobToCanvas(blob)
  const attempts = [
    () => new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.35 }),
    () => new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.3 }),
    async () => { await loadSsd(faceapi); return new faceapi.SsdMobilenetv1Options({ minConfidence: 0.4 }) },
  ]
  const run = async (makeOptions) => {
    const result = await faceapi.detectSingleFace(canvas, await makeOptions()).withFaceLandmarks().withFaceDescriptor()
    return result ? Array.from(result.descriptor, (v) => Math.round(v * 1e5) / 1e5) : null
  }
  for (const makeOptions of attempts) {
    const d = await run(makeOptions)
    if (d) return d
  }
  const tf = faceapi.tf
  const prev = tf.getBackend()
  if (prev === 'cpu') return null
  try {
    await tf.setBackend('cpu')
    await tf.ready()
    return (await run(attempts[0])) || (await run(attempts[2]))
  } catch {
    return null
  } finally {
    try { await tf.setBackend(prev); await tf.ready() } catch { /* qolgan backend bilan davom etadi */ }
  }
}

// Ba'zi iPhone'larda grafik protsessor (WebGL) bilan yuz umuman topilmaydi.
// Shunda butunlay protsessorga (cpu) o'tamiz — sekinroq, lekin hamma joyda to'g'ri ishlaydi.
export async function switchToCpu() {
  const faceapi = await loadFaceModels()
  if (faceapi.tf.getBackend() === 'cpu') return false
  await faceapi.tf.setBackend('cpu')
  await faceapi.tf.ready()
  return true
}

// Kadr deyarli qora bo'lsa (iPhone'da videodan rasm olinmay qolishi) — true
export function isBlankCanvas(canvas) {
  const c = document.createElement('canvas')
  c.width = 16
  c.height = 16
  const ctx = c.getContext('2d')
  ctx.drawImage(canvas, 0, 0, 16, 16)
  const d = ctx.getImageData(0, 0, 16, 16).data
  let sum = 0
  for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2]
  return sum / (d.length / 4) / 3 < 8
}

// Masofa (0 — bir xil) -> o'xshashlik foizi
export const similarity = (distance) => (distance == null ? null : Math.max(0, Math.round((1 - distance) * 100)))

// Jonli kamerada yuz bormi — tez tekshiruv (faqat kichik detektor, deskriptorsiz).
// Videoni avval kichik rasmga (canvas) chizamiz: iPhone Safari'da videodan to'g'ridan-to'g'ri o'qish ba'zan bo'sh kadr beradi.
let frame = null
export async function faceInVideo(video) {
  const faceapi = await loadFaceModels()
  if (!video || !video.videoWidth) return false
  const size = Math.min(video.videoWidth, video.videoHeight)
  const out = 320
  frame ||= document.createElement('canvas')
  frame.width = out
  frame.height = out
  frame.getContext('2d').drawImage(video, (video.videoWidth - size) / 2, (video.videoHeight - size) / 2, size, size, 0, 0, out, out)
  const r = await faceapi.detectSingleFace(frame, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 }))
  return Boolean(r)
}
