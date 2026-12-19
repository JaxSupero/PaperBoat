// [API 12+] 书架只解码进入可视区域的缩略图。外层按书籍和封面路径生成列表键。
import { image } from '@kit.ImageKit';
import { loadBookCoverPixelMap } from '../data/BookCover';

@Component
export struct ShelfCover {
  @Prop coverPath: string = '';
  @Prop format: string = '';
  @State private pixels: image.PixelMap | null = null;
  private generation: number = 0;
  private visible: boolean = false;

  aboutToDisappear(): void {
    this.setVisible(false);
  }

  private setVisible(value: boolean): void {
    if (value === this.visible) return;
    this.visible = value;
    this.generation++;
    if (!value) {
      const old: image.PixelMap | null = this.pixels;
      this.pixels = null;
      if (old !== null) void old.release().catch((): void => {});
    } else if (this.coverPath.length > 0) {
      void this.load(this.coverPath, this.generation);
    }
  }

  private async load(path: string, generation: number): Promise<void> {
    try {
      const next: image.PixelMap = await loadBookCoverPixelMap(path, true);
      if (this.generation !== generation || this.coverPath !== path || !this.visible) {
        await next.release();
        return;
      }
      this.pixels = next;
    } catch (_) { /* 文件不可用时仍可从占位封面打开本书。 */ }
  }

  build() {
    Stack() {
      if (this.pixels !== null) {
        Image(this.pixels).width(62).height(82).objectFit(ImageFit.Cover);
      } else {
        Text('读').fontSize(27).fontWeight(FontWeight.Bold).fontColor('#EFF3E8');
      }
    }.width(62).height(82).borderRadius(8).clip(true)
    .backgroundColor(this.format === 'epub' ? '#54786A' : '#B67B51')
    .onVisibleAreaChange([0], (visible: boolean): void => { this.setVisible(visible); });
  }
}
