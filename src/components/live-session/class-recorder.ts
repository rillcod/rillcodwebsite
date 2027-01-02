import { KINDS, PART_BYTES, PICTURE, fitInside } from '@/lib/live-sessions/recording-rules';

/**
 * Our own class recorder. It runs in the teacher's browser and makes one video from two things only: the
 * screen the teacher shares and the teacher's voice. No camera and no child's voice ever goes in.
 *
 * It lives outside React on purpose: the class screen is rebuilt when the internet drops and comes back,
 * and the lesson must go on being recorded through that.
 */
export type Source = { screen: () => MediaStreamTrack | null; voices: () => MediaStreamTrack[] };
type State = 'recording' | 'saving' | 'saved' | 'failed';
type Send = (part: number, body: Blob) => Promise<void>;
type Finish = (seconds: number) => Promise<void>;

export const recorderKind = () => (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream
  ? null : KINDS.find((k) => MediaRecorder.isTypeSupported(k.mime)) ?? null);

/** A clock that keeps its pace when the teacher is looking at another tab, where the page's own timers sleep. */
function steadyClock(ms: number, tick: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = tick;
    return () => { worker.terminate(); URL.revokeObjectURL(url); };
  } catch {
    const timer = setInterval(tick, ms);
    return () => clearInterval(timer);
  }
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const TRIES = [2_000, 5_000, 15_000, 30_000, 60_000];

export class ClassRecorder {
  state: State = 'recording';
  private recorder: MediaRecorder;
  private canvas = document.createElement('canvas');
  private video = document.createElement('video');
  private showing: MediaStreamTrack | null = null;
  private audio = new AudioContext();
  private out = this.audio.createMediaStreamDestination();
  private heard = new Map<string, MediaStreamAudioSourceNode>();
  private waiting: Blob[] = [];
  private size = 0;
  private part = 0;
  private queue: Promise<void> = Promise.resolve();
  private stopClock: () => void;
  private started = Date.now();
  private ended: Promise<State>;

  constructor(private title: string, private source: Source, kind: NonNullable<ReturnType<typeof recorderKind>>, private send: Send, private finish: Finish, private changed: (state: State) => void) {
    this.canvas.width = PICTURE.width; this.canvas.height = PICTURE.height;
    this.video.muted = true; this.video.playsInline = true;
    this.draw();
    const picture = this.canvas.captureStream(PICTURE.perSecond);
    this.recorder = new MediaRecorder(new MediaStream([...picture.getVideoTracks(), ...this.out.stream.getAudioTracks()]), { mimeType: kind.mime, videoBitsPerSecond: PICTURE.bits, audioBitsPerSecond: PICTURE.voiceBits });
    this.recorder.ondataavailable = (event) => { if (event.data.size) { this.waiting.push(event.data); this.size += event.data.size; this.passFull(kind.type); } };
    this.ended = new Promise((done) => { this.recorder.onstop = () => { void this.close(kind.type).then(done); }; });
    this.recorder.start(5_000);
    this.stopClock = steadyClock(Math.round(1000 / PICTURE.perSecond), () => this.tick());
    void this.audio.resume();
    window.addEventListener('beforeunload', this.leaving);
  }

  /** After the internet came back the class has new tracks; the recording goes on with them. */
  use(source: Source) { this.source = source; }
  stop(): Promise<State> {
    if (this.recorder.state !== 'inactive') { this.set('saving'); this.recorder.stop(); }
    return this.ended;
  }

  private set(state: State) { this.state = state; this.changed(state); }
  private leaving = (event: BeforeUnloadEvent) => { if (this.state === 'saving') event.preventDefault(); };

  private tick() {
    const screen = this.source.screen();
    if (screen !== this.showing) {
      this.showing = screen;
      this.video.srcObject = screen ? new MediaStream([screen]) : null;
      if (screen) void this.video.play().catch(() => {});
    }
    const voices = this.source.voices();
    for (const [id, node] of this.heard) if (!voices.some((v) => v.id === id)) { node.disconnect(); this.heard.delete(id); }
    for (const voice of voices) if (!this.heard.has(voice.id)) {
      const node = this.audio.createMediaStreamSource(new MediaStream([voice]));
      node.connect(this.out); this.heard.set(voice.id, node);
    }
    if (this.audio.state === 'suspended') void this.audio.resume();
    this.draw();
  }

  private draw() {
    const pen = this.canvas.getContext('2d');
    if (!pen) return;
    const { width, height } = this.canvas;
    pen.fillStyle = '#0B132B'; pen.fillRect(0, 0, width, height);
    const box = this.showing ? fitInside(this.video.videoWidth, this.video.videoHeight, width, height) : null;
    if (box) { pen.drawImage(this.video, box.x, box.y, box.width, box.height); return; }
    // The teacher is only talking, so whoever watches later sees which class this is and not a black picture.
    pen.textAlign = 'center'; pen.fillStyle = '#ffffff'; pen.font = '700 48px system-ui, sans-serif';
    pen.fillText(this.title, width / 2, height / 2 - 12, width - 160);
    pen.fillStyle = '#b8c0d4'; pen.font = '400 28px system-ui, sans-serif';
    pen.fillText('The teacher is talking', width / 2, height / 2 + 44);
  }

  /** The storage joins parts only when all but the last are exactly the same size, so each is cut to measure. */
  private passFull(type: string) {
    while (this.size >= PART_BYTES) {
      const all = new Blob(this.waiting, { type });
      this.pass(all.slice(0, PART_BYTES, type));
      this.waiting = [all.slice(PART_BYTES, all.size, type)]; this.size = all.size - PART_BYTES;
    }
  }

  private pass(body: Blob) {
    const part = (this.part += 1);
    // One after the other, and tried again when the internet is down. The class itself never waits for it.
    this.queue = this.queue.then(async () => {
      for (let i = 0; ; i += 1) {
        try { await this.send(part, body); return; }
        catch (cause) { if (i >= TRIES.length) throw cause; await wait(TRIES[i]); }
      }
    });
    this.queue.catch(() => { if (this.state === 'recording') void this.stop(); });
  }

  private async close(type: string): Promise<State> {
    this.stopClock();
    for (const node of this.heard.values()) node.disconnect();
    this.video.srcObject = null;
    void this.audio.close().catch(() => {});
    const seconds = Math.round((Date.now() - this.started) / 1000);
    this.passFull(type);
    if (this.size) { this.pass(new Blob(this.waiting, { type })); this.waiting = []; this.size = 0; }
    const sent = await this.queue.then(() => true, () => false);
    // Even when a part was lost, what arrived before it is a good video.
    const kept = await this.finish(seconds).then(() => true, () => false);
    window.removeEventListener('beforeunload', this.leaving);
    this.set(sent && kept ? 'saved' : 'failed');
    return this.state;
  }
}
