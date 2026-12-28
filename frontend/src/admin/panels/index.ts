/**
 * The editor panels the admin shell mounts. Every panel takes the same props:
 * the loaded capsule, and a callback to refetch it after a successful write;
 * Reflect and Practice take the guide they edit (`storyGuide`, `filmGuide`),
 * so a Go Beyond film's guide is edited with them too.
 */
export type { PanelProps } from './Fields';

export { FilmPanel } from './FilmPanel';
export { ReflectPanel } from './ReflectPanel';
export { PracticePanel } from './PracticePanel';
export { filmGuide, storyGuide } from './guideOwner';
export { DetailsPanel } from './DetailsPanel';
export { PreviewPanel } from './PreviewPanel';
export { StoryboardPanel } from './StoryboardPanel';
export { StoryFieldsForm } from './StoryFieldsForm';
export { BtsPanel } from './BtsPanel';
export { BtsPhotos } from './BtsPhotos';
