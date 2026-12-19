import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { ReadingActivityBatch, readingDateKey } from '../model/ReaderModels';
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
  private foreground: boolean = true;
  private readingSession: string = '';
  private readingBookId: string = '';
  private readingSince: number | undefined = undefined;
  private activity: ReadingActivityBatch[] = [];
  private checkpointTimerId: number | undefined = undefined;

  async init(context: common.UIAbilityContext): Promise<void> {
    await this.store.init(context);
    this.initialized = true;
    if (this.positions.size > 0 || this.activity.length > 0) {
      this.scheduleSave();
    }
    this.scheduleCheckpoint();
  }

  /** 只在有效 opened 之后调用；重复 opened 不重置时钟或增加会话。 */
  startReading(sessionId: string, bookId: string = ''): void {
    const next: string = sessionId.trim();
    if (next.length === 0 || next.length > 128 || (bookId.length > 0 && !/^[A-Za-z0-9_-]{1,80}$/.test(bookId))) return;
    if (next === this.readingSession && bookId === this.readingBookId) return;
    this.stopReading();
    this.readingSession = next;
    this.readingBookId = bookId;
    this.resumeReading();
  }

  /** 立即停止计时并封存未写入区间；调用者可 await flush() 确认落库。 */
  stopReading(): void {
    this.captureReading();
    this.readingSince = undefined;
    this.readingSession = '';
    this.readingBookId = '';
    this.clearCheckpoint();
    if (this.activity.length > 0) this.scheduleSave();
  }

  setForeground(value: boolean): void {
    if (value === this.foreground) return;
    if (!value) {
      this.captureReading();
      this.readingSince = undefined;
      this.clearCheckpoint();
      if (this.activity.length > 0) this.scheduleSave();
    }
    this.foreground = value;
    if (value) this.resumeReading();
  }

  private resumeReading(): void {
    if (!this.foreground || this.readingSession.length === 0 || this.readingSince !== undefined) return;
    const now: number = Date.now();
    this.readingSince = now;
    // 零时长标记使刚打开的会话也可计数；恢复前台仍按 session_id 去重。
    this.queueActivity(readingDateKey(now), 0, now);
    this.scheduleSave();
    this.scheduleCheckpoint();
  }

  private queueActivity(date: string, durationMs: number, lastReadAt: number): void {
    this.activity.push({
      batchId: util.generateRandomUUID(false), sessionId: this.readingSession, bookId: this.readingBookId,
      date: date, durationMs: durationMs, lastReadAt: lastReadAt
    });
  }

  /** 先封存毫秒再推进时钟，失败重试始终复用原批次，不会再次累计。 */
  private captureReading(): void {
    if (this.readingSince === undefined) return;
    const now: number = Date.now();
    let cursor: number = this.readingSince;
    this.readingSince = now;
    while (cursor < now) {
      const midnight: Date = new Date(cursor);
      midnight.setHours(24, 0, 0, 0);
      const end: number = Math.min(now, midnight.getTime());
      this.queueActivity(readingDateKey(cursor), end - cursor, end);
      cursor = end;
    }
  }

  private clearCheckpoint(): void {
    if (this.checkpointTimerId !== undefined) clearTimeout(this.checkpointTimerId);
    this.checkpointTimerId = undefined;
  }

  private scheduleCheckpoint(): void {
    if (!this.initialized || this.readingSince === undefined || this.checkpointTimerId !== undefined) return;
    this.checkpointTimerId = setTimeout((): void => {
      this.checkpointTimerId = undefined;
      // 活跃会话每 30 秒重试；进度与统计失败批次都保留到下一次 flush。
      void this.flush().catch((): void => {});
    }, 30000);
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
      // Keep failed positions and reading batches pending for the next flush.
      void this.flush().catch((): void => {});
    }, 300);
  }

  /** Persist remembered positions and all foreground reading time captured so far. */
  flush(): Promise<void> {
    this.clearTimer();
    this.captureReading();
    this.scheduleCheckpoint();
    if (!this.initialized) {
      return Promise.resolve();
    }
    if (this.flushing !== undefined) {
      return this.flushing;
    }
    this.flushing = this.drain().then((): Promise<void> => {
      this.flushing = undefined;
      // drain 判空后仍可能有微任务入队；原调用者必须继续等待这些写入。
      if (this.positions.size > 0 || this.activity.length > 0) return this.flush();
      return Promise.resolve();
    }, (error: Error): Promise<void> => {
      this.flushing = undefined;
      // 失败批次留待下一次显式 flush 或检查点，避免持续失败时无限重试。
      return Promise.reject(error);
    });
    return this.flushing;
  }

  private async drain(): Promise<void> {
    while (true) {
      this.clearTimer();
      let activityError: Error | undefined = undefined;
      while (this.activity.length > 0) {
        const batch: ReadingActivityBatch = this.activity[0];
        try {
          await this.store.saveReadingActivity(batch);
          this.activity.shift();
        } catch (error) {
          // 统计不可用不能阻塞既有阅读位置；原批次不出队、不立即重试。
          activityError = error instanceof Error ? error : new Error(String(error));
          break;
        }
      }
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
      if (activityError !== undefined) throw activityError;
      if (this.positions.size === 0 && this.activity.length === 0) {
        return;
      }
    }
  }
}

export const readerRuntime: ReaderRuntime = new ReaderRuntime();
