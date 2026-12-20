export const IMAGE_POOL_TRANSFER_300ES = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_src;
uniform sampler2D u_patch;
uniform vec2 u_canvas_size;
uniform vec2 u_patch_size;
uniform vec2 u_offset;
uniform vec2 u_scale;
uniform float u_rotate;
uniform vec2 u_flip;

void main() {
  vec4 dst = texture(u_src, v_uv);
  vec2 canvas = u_canvas_size;
  vec2 pt = u_patch_size;

  // Top-down canvas pixel-center coordinates (v_uv.y = 0 at top)
  vec2 target = v_uv * canvas;

  vec2 rel = target - u_offset;
  vec2 src_center = (pt * u_scale) * 0.5;
  vec2 centered = rel - src_center;

  float cosr = cos(u_rotate);
  float sinr = sin(u_rotate);
  vec2 rotated = vec2(
    centered.x * cosr + centered.y * sinr,
    -centered.x * sinr + centered.y * cosr
  ) + src_center;

  vec2 src = rotated / u_scale;
  if (u_flip.x > 0.5) {
    src.x = pt.x - src.x;
  }
  if (u_flip.y > 0.5) {
    src.y = pt.y - src.y;
  }

  if (src.x < 0.0 || src.y < 0.0 || src.x >= pt.x || src.y >= pt.y) {
    outColor = dst;
    return;
  }

  vec2 uv = src / pt;
  vec4 srcColor = texture(u_patch, uv);

  // W3C Porter-Duff Source-Over (straight alpha)
  float sa = srcColor.a;
  float da = dst.a;
  float outA = sa + da * (1.0 - sa);
  vec3 outRgb = outA > 0.0 ? (srcColor.rgb * sa + dst.rgb * da * (1.0 - sa)) / outA : vec3(0.0);
  outColor = vec4(outRgb, outA);
}
`;
