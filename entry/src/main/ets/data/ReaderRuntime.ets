import { common } from '@kit.AbilityKit';
import { ReaderStore } from './ReaderStore';

interface PendingPosition {
  bookId: string;
  location: string;
  fraction: number;
  label: string;
}

/** Shared by the page and UIAbility; importing it does not register lifecycle callbacks. */
export class ReaderRuntime {
  readonly store: ReaderStore = new ReaderStore();
  private initialized: boolean = false;
  private positions: Map<string, PendingPosition> = new Map<string, PendingPosition>();
  private timerId: number | undefined = undefined;
  private flushing: Promise<void> | undefined = undefined;

  async init(context: common.UIAbilityContext): Promise<void> {
    await this.store.init(context);
    this.initialized = true;
    if (this.positions.size > 0) {
      this.scheduleSave();
    }
  }

  remember(bookId: string, location: string, fraction: number, label: string): void {
    if (bookId.length === 0 || location.length === 0 || location.length > 16384) {
      return;
    }
    this.positions.set(bookId, { bookId: bookId, location: location, fraction: fraction, label: label });
    this.scheduleSave();
  }

  private clearTimer(): void {
    if (this.timerId !== undefined) {
      clearTimeout(this.timerId);
      this.timerId = undefined;
    }
  }

  private scheduleSave(): void {
    this.clearTimer();
    if (!this.initialized) {
      return;
    }
    this.timerId = setTimeout((): void => {
      this.timerId = undefined;
      // Keep failed positions pending; an explicit flush reports the error and can retry.
      void this.flush().catch((): void => {});
    }, 300);
  }

  /** Immediately persist all remembered positions, including updates received while awaiting I/O. */
  flush(): Promise<void> {
    this.clearTimer();
    if (!this.initialized) {
      return Promise.resolve();
    }
    if (this.flushing !== undefined) {
      return this.flushing;
    }
    this.flushing = this.drain().finally((): void => {
      this.flushing = undefined;
    });
    return this.flushing;
  }

  private async drain(): Promise<void> {
    while (true) {
      this.clearTimer();
      while (this.positions.size > 0) {
        const batch: PendingPosition[] = Array.from(this.positions.values());
        for (const position of batch) {
          if (this.positions.get(position.bookId) !== position) {
            continue;
          }
          await this.store.saveProgress(position.bookId, position.location, position.fraction, position.label);
          // A newer relocate for this book may have arrived during the write.
          if (this.positions.get(position.bookId) === position) {
            this.positions.delete(position.bookId);
          }
        }
      }
      await this.store.flush();
      if (this.positions.size === 0) {
        return;
      }
    }
  }
}

export const readerRuntime: ReaderRuntime = new ReaderRuntime();
