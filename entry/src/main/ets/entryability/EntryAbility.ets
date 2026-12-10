import { UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { readerRuntime } from '../data/ReaderRuntime';

export default class EntryAbility extends UIAbility {
  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/Index', (error) => {
      if (error.code !== 0) {
        hilog.error(0x0000, 'HarmonyReader', 'Page load failed: %{public}s', JSON.stringify(error));
      }
    });
  }

  onForeground(): void {
    readerRuntime.setForeground(true);
  }

  onBackground(): void {
    readerRuntime.setForeground(false);
    void readerRuntime.flush().catch((): void => {});
  }

  onDestroy(): Promise<void> {
    readerRuntime.stopReading();
    return readerRuntime.flush();
  }
}
