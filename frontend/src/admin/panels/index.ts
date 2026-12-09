/**
 * The editor panels the admin shell mounts. Every panel takes the same props:
 * the loaded capsule, and a callback to refetch it after a successful write.
 */
export type { PanelProps } from './Fields';

export { FilmPanel } from './FilmPanel';
export { ReflectPanel } from './ReflectPanel';
export { PracticePanel } from './PracticePanel';
export { DetailsPanel } from './DetailsPanel';
export { PreviewPanel } from './PreviewPanel';
export { StoryboardPanel } from './StoryboardPanel';
export { StoryFieldsForm } from './StoryFieldsForm';
export { BtsPanel } from './BtsPanel';
export { BtsPhotos } from './BtsPhotos';
