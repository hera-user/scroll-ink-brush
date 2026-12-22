/* Scroll Ink Brush. Pure image operations shared by the app and the replay.
 * Grayscale in [0,255], binary masks in {0,1}, arrays in row-major order. */
const InkBrush = (() => {
  function create(width, height) {
    const n = width * height;
    if (!Number.isInteger(n) || n < 1 || n > 4096 ** 2) throw Error("Invalid patch dimensions");
    const seen = new Uint32Array(n);
    const queue = new Int32Array(n);
    let epoch = 0;

    // The distance to an existing target pixel only matters below the radius cap.
    function localRadius(mask, x, y, target, limit) {
      const unit = limit / 16;
      const reach = Math.ceil((limit - unit) / 1.4);
      let near = reach * reach;
      for (let j = Math.max(0, y-reach); j <= Math.min(height-1, y+reach); j++) {
        const dy2 = (j-y)**2;
        if (dy2 >= near) continue;
        for (let i = Math.max(0,x-reach); i <= Math.min(width-1,x+reach); i++) {
          if (mask[j*width+i] === target) near = Math.min(near, dy2 + (i-x)**2);
        }
      }
      return Math.min(limit, 1.4 * Math.sqrt(near) + unit);
    }

    // Supply the mask at pointer-down for a guided drag. This keeps each
    // sample's shape independent of earlier marks in the same gesture.
    function stamp(prob, mask, x, y, target, tool="guided", size=128, before=mask) {
      if (prob.length !== n || mask.length !== n || !Number.isInteger(x) || x < 0 ||
          x >= width || !Number.isInteger(y) || y < 0 || y >= height ||
          (target !== 0 && target !== 1) || !(size >= 1 && size <= 1024)) {
        throw Error("Invalid brush input");
      }
      const seed = y*width + x;
      if (before.length!==n) throw Error("Invalid gesture reference");
      if (before[seed] === target && tool === "guided") return 0;
      const guided = tool === "guided" || tool === "adaptive";
      const radius = guided ? localRadius(before,x,y,target,size) : size;
      let changed = 0;
      if (tool === "disk" || tool === "adaptive") {
        for (let j = Math.max(0, Math.ceil(y-radius)); j <= Math.min(height-1,y+radius); j++) {
          const half = Math.floor(Math.sqrt(Math.max(0, radius*radius-(j-y)**2)));
          for (let i=Math.max(0,x-half); i<=Math.min(width-1,x+half); i++) {
            const k=j*width+i;
            if (mask[k] !== target) {mask[k]=target; changed++;}
          }
        }
        return changed;
      }
      if (tool !== "guided" && tool !== "wand") throw Error("Unknown brush");
      const polarity = target ? 1 : -1;
      const maxRadius = size * 1.75;
      const base = prob[seed];
      if (++epoch === 0xffffffff) {seen.fill(0); epoch = 1;}
      let head = 0, tail = 0;
      function visit(k, i, j) {
        if (seen[k] === epoch) return;
        seen[k] = epoch;
        const d2 = (x-i)**2 + (y-j)**2;
        if (tool === "wand") {
          if (d2 > size*size || Math.abs(prob[k]-base)>85) return;
        } else {
          if (before[k] === target || d2 > maxRadius*maxRadius) return;
          const scale = 1 + .6 * polarity * (prob[k]-base) / 128;
          const r = radius * Math.max(.28, Math.min(1.85, scale));
          if (d2 > r*r) return;
        }
        queue[tail++] = k;
      }
      visit(seed,x,y);
      while (head < tail) {
        const k = queue[head++], i = k%width, j = Math.floor(k/width);
        if (mask[k] !== target) {mask[k]=target; changed++;}
        if (i > 0) visit(k-1,i-1,j);
        if (i+1 < width) visit(k+1,i+1,j);
        if (j > 0) visit(k-width,i,j-1);
        if (j+1 < height) visit(k+width,i,j+1);
      }
      return changed;
    }
    return {stamp};
  }
  return {create};
})();
if (typeof module !== "undefined") module.exports = InkBrush;
