export interface ReaderAnnotation {
  id: string;
  bookId: string;
  location: string;
  text: string;
  chapter: string;
  kind: string;
  color: string;
  note: string;
  createdAt: number;
  updatedAt: number;
  progress: number;
}

// Anx Reader v1.15.0-beta.3 note_annotations.dart colors, normalized to lowercase.
export const ANNOTATION_COLORS: string[] = [
  '#66ccff', '#ff0000', '#00ff00', '#eb3bff', '#ffd700'
];

export const ANNOTATION_KINDS: string[] = ['highlight', 'underline'];
