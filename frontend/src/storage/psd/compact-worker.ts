/** The PSD compaction worker (compact-job.ts; started by compact-old.ts). */
import { createCompactor, type CompactJob } from './compact-job';

const compactor = createCompactor();

self.onmessage = async (e: MessageEvent<CompactJob>) => {
  try {
    const reply = await compactor.run(e.data);
    const transfer = 'shell' in reply && reply.shell ? [reply.shell] : 'raw' in reply && reply.raw ? [reply.raw] : [];
    (self as unknown as Worker).postMessage(reply, transfer);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: e.data.id, error: String(err) });
  }
};
