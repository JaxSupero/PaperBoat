import { ANNOTATION_COLORS, ANNOTATION_KINDS } from '../model/AnnotationModels';
import { AnnotationPreferences } from '../model/AnnotationPreferences';

// Fixed Anx Reader v1.15.0-beta.3 defaults; Harmony memory uses #lowercase color.
export function defaultAnnotationPreferences(): AnnotationPreferences {
  return { annotationType: 'highlight', annotationColor: '#66ccff', autoMarkSelection: false };
}

/** Normalize fields independently; malformed truthy values must never enable auto-marking. */
export function normalizeAnnotationPreferences(value: AnnotationPreferences): AnnotationPreferences {
  const fallback: AnnotationPreferences = defaultAnnotationPreferences();
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fallback;
  const color: string = typeof value.annotationColor === 'string' ?
    '#' + value.annotationColor.trim().replace(/^#/, '').toLowerCase() : fallback.annotationColor;
  return {
    annotationType: ANNOTATION_KINDS.includes(value.annotationType) ? value.annotationType : fallback.annotationType,
    annotationColor: ANNOTATION_COLORS.includes(color) ? color : fallback.annotationColor,
    autoMarkSelection: value.autoMarkSelection === true
  };
}
