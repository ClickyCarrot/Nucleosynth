export const Camera = {
	x: 0,
	y: 0,
	zoom: 1,
	minZoom: 0.3,
	maxZoom: 3,

	screenToWorld(sx, sy, w, h) {
		return {
			x: (sx - w / 2) / this.zoom + this.x,
			y: (sy - h / 2) / this.zoom + this.y,
		};
	},

	apply(ctx, w, h) {
		ctx.translate(w / 2, h / 2);
		ctx.scale(this.zoom, this.zoom);
		ctx.translate(-this.x, -this.y);
	},

	pan(dx, dy) {
		this.x -= dx / this.zoom;
		this.y -= dy / this.zoom;
	},

	// Zoom toward the mouse so the point under the cursor stays put
	zoomAt(sx, sy, w, h, factor) {
		const before = this.screenToWorld(sx, sy, w, h);
		this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
		const after = this.screenToWorld(sx, sy, w, h);
		this.x += before.x - after.x;
		this.y += before.y - after.y;
	},
};
