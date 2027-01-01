import { EventEmitter } from 'node:events';
import { serve, type FromWorker, type ToWorker } from './index-worker';

// For the tests only.

/** Stands in for the process, with the real worker in it. `onAsk` can keep a message from the worker. */
export class FakeProcess extends EventEmitter {
  readonly asked: ToWorker[] = [];
  readonly said: FromWorker[] = [];
  ended = false;
  private readonly port = new EventEmitter();

  constructor(private readonly onAsk: (message: ToWorker, self: FakeProcess) => 'hold' | void) {
    super();
    serve({
      on: (event, listener) => this.port.on(event, listener),
      postMessage: (message) => setImmediate(() => this.say(message)),
    });
  }
  say(message: FromWorker) {
    this.said.push(message);
    if (!this.ended) this.emit('message', message);
  }
  postMessage(message: ToWorker) {
    this.asked.push(message);
    if (this.onAsk(message, this) === 'hold') return;
    setImmediate(() => !this.ended && this.port.emit('message', { data: structuredClone(message) }));
  }
  exit() {
    this.ended = true;
    this.emit('exit', 1);
  }
  kill() {
    this.ended = true;
    setImmediate(() => this.emit('exit', 0));
    return true;
  }
  read = () => this.asked.flatMap((m) => (m.do === 'read' ? [m.file.key] : []));
}
