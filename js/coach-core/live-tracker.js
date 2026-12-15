import { PoseTracker } from '../../engine/pose.js';
import { maskContour } from './mask-contour.mjs';

// The site's visual mask is separate from the unmodified measurement engine.
export class LiveTracker extends PoseTracker {
  async _create(delegate) {
    const landmarker = await super._create(delegate);
    await landmarker.setOptions({ outputSegmentationMasks: true });
    const detect = landmarker.detectForVideo.bind(landmarker);
    landmarker.detectForVideo = (...args) => {
      const result = detect(...args);
      try {
        const mask = result.segmentationMasks?.[0];
        this.contour = mask ? maskContour(mask.getAsFloat32Array(), mask.width, mask.height) : [];
        return result;
      } finally { result.segmentationMasks?.forEach(mask => mask.close()); }
    };
    return landmarker;
  }
  _detect(video, ts) {
    const frame = super._detect(video, ts);
    return frame ? { ...frame, contour: this.contour || [] } : null;
  }
}
