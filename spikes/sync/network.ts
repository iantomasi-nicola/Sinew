/** Synthetic transport for R1. No timers, randomness, I/O or implicit retries. */
export type Envelope<T> = Readonly<{
  deliveryId: number;
  messageId: number;
  from: string;
  to: string;
  payload: T;
}>;

export type NetworkAction<T> =
  | Readonly<{ type: 'send'; from: string; to: string; payload: T }>
  | Readonly<{ type: 'deliver' | 'drop' | 'duplicate'; deliveryId: number }>;

export type NetworkEvent<T> = Readonly<{
  step: number;
  action: NetworkAction<T>;
  envelope: Envelope<T>;
}>;

/**
 * Callers explicitly schedule every action, including reordering and recovery.
 * Payloads must be structured-cloneable synthetic DTOs, not live app objects.
 * Delivery IDs identify queue entries; duplicates keep the logical message ID.
 */
export class DeterministicNetwork<T> {
  private nextDeliveryId = 1;
  private readonly queue = new Map<number, Envelope<T>>();
  private readonly history: NetworkEvent<T>[] = [];

  apply(action: NetworkAction<T>): NetworkEvent<T> {
    // Clone before any mutation: invalid/uncloneable inputs cannot consume IDs.
    const command = structuredClone(action);
    let envelope: Envelope<T>;
    if (command.type === 'send') {
      const deliveryId = this.nextDeliveryId++;
      envelope = {
        deliveryId,
        messageId: deliveryId,
        from: command.from,
        to: command.to,
        payload: structuredClone(command.payload),
      };
      this.queue.set(deliveryId, envelope);
    } else {
      const pending = this.queue.get(command.deliveryId);
      if (pending === undefined) {
        throw new Error(`Delivery ${command.deliveryId} is not pending`);
      }
      if (command.type === 'duplicate') {
        envelope = { ...structuredClone(pending), deliveryId: this.nextDeliveryId++ };
        this.queue.set(envelope.deliveryId, envelope);
      } else {
        envelope = pending;
        this.queue.delete(command.deliveryId);
      }
    }
    const event: NetworkEvent<T> = {
      step: this.history.length + 1,
      action: command,
      envelope: structuredClone(envelope),
    };
    this.history.push(event);
    return structuredClone(event);
  }

  pending(): readonly Envelope<T>[] {
    return structuredClone([...this.queue.values()]);
  }

  trace(): readonly NetworkEvent<T>[] {
    return structuredClone(this.history);
  }
}

export function replayNetwork<T>(actions: readonly NetworkAction<T>[]): DeterministicNetwork<T> {
  const network = new DeterministicNetwork<T>();
  for (const action of actions) network.apply(action);
  return network;
}
