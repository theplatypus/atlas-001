export { snapshotForDetail, storedLakes } from './snapshot.js';
export type {
	DetailField,
	DetailLake,
	DetailLakes,
	DetailRiver,
	DetailSkeleton,
	DetailSnapshot
} from './snapshot.js';
export {
	createWorldDetail,
	DETAIL_THRESHOLD_PX,
	MAX_DETAIL_ZOOM,
	reliefFields,
	storedValley,
	valleyCalm
} from './detail.js';
export type { Bounds, WorldDetail } from './detail.js';
export { sampleBicubic, sampleBilinear, sampleBSpline } from './bicubic.js';
