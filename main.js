// Samuel Landis | November 30 2026
// Keeper of the Sun: renderer and game loop
// Everything is inside one function so our names (canvas, gl, ...) do not clash with the fluid library
// The library's splat() is the only thing we call from it
(() => {

// Colors
const PALETTE = {
  skyDay: [0.45, 0.72, 0.95], skyDusk: [0.85, 0.42, 0.22], skyNight: [0.03, 0.05, 0.12],
  sand: [1.0, 0.92, 0.78], sandStone: [1.0, 0.92, 0.78], stone: [0.85, 0.72, 0.62], water: [0.12, 0.45, 0.55],
  sunTint: [1.4, 1.15, 0.8], star: [1.0, 0.82, 0.42], starWhite: [1.0, 0.97, 0.9],
  ambientDay: [0.3, 0.27, 0.25], ambientNight: [0.06, 0.08, 0.16]
};

// Shaders (Phong and bump mapping in world space, with a shadow map)
const VERTEX_SHADER = `#version 300 es
in vec3 aPosition;
in vec3 aNormal;
in vec3 aTangent;
in vec2 aTexCoord;

uniform mat4 uModel, uView, uProjection, uLightVP;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vTangent;
out vec2 vTexCoord;
out vec4 vLightClip;

void main() {
  vec4 world = uModel * vec4(aPosition, 1.0);
  vWorld = world.xyz;
  mat3 m = mat3(uModel);
  vNormal = transpose(inverse(m)) * aNormal;   // inverse transpose for non-uniform scaling
  vTangent = m * aTangent;
  vTexCoord = aTexCoord;
  vLightClip = uLightVP * world;               // where this point is as seen from the sun
  gl_Position = uProjection * uView * world;
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec3 vWorld;
in vec3 vNormal;
in vec3 vTangent;
in vec2 vTexCoord;
in vec4 vLightClip;

uniform sampler2D uTexture;
uniform sampler2D uTexture2; 
uniform float uBlend;
uniform sampler2D uShadowMap;
uniform int uMode;            // 0 = lit object, 1 = the sun itself, 2 = water
uniform vec3 uSunPos, uSunColor, uAmbient, uEye, uSky;
uniform vec3 uTint, uGlow;
uniform vec3 uReflPos, uReflColor;   // light bounced off the pond (black = none)    // uGlow = light the object gives off (opening pyramids)
uniform vec2 uTexScale;
uniform float uClipY, uTime;

out vec4 fragColor;

const float bumpScale = 3.0;

// luminance of the texture is used as a height map (bump mapping)
float height(vec2 uv) {
  vec3 c = texture(uTexture, uv).rgb;
  return 1.0 - dot(c, vec3(0.299, 0.587, 0.114));
}

// 1 = lit, 0 = in shadow: compare our depth with the closest depth the sun saw (3x3 average)
float shadow() {
  vec3 p = vLightClip.xyz / vLightClip.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  vec2 texel = 1.0 / vec2(textureSize(uShadowMap, 0));
  float lit = 0.0;
  for (int i = -1; i <= 1; i++)
    for (int j = -1; j <= 1; j++)
      lit += (p.z - 0.003 > texture(uShadowMap, p.xy + vec2(i, j) * texel).r) ? 0.0 : 1.0;
  return lit / 9.0;
}

uniform vec3 uMoonDir, uMoonColor;
const vec3 Kd = vec3(0.8), Ks = vec3(0.4);
const vec3 ATT = vec3(1.0, 0.0, 0.002);       // a, b, c in 1 / (a + b·d + c·d²)
const float SHININESS = 64.0;                 // Blinn exponent

vec3 calculateLight(vec4 lightPos, vec3 lightColor, vec3 N, vec3 V, vec3 baseColor, float visibility) {
  vec3 Lv = lightPos.w == 0.0 ? normalize(lightPos.xyz) : lightPos.xyz - vWorld;
  float d = length(Lv);
  vec3 L = Lv / max(d, 1e-4);
  float att = lightPos.w == 0.0 ? 1.0 : 1.0 / (ATT.x + ATT.y * d + ATT.z * d * d);
  float cosTheta = max(dot(N, L), 0.0);
  vec3 H = normalize(L + V);                  // Blinn-Phong halfway vector
  float spec = pow(max(dot(N, H), 0.0), SHININESS) * step(0.0, dot(N, L));
  return att * visibility * lightColor * (Kd * baseColor * cosTheta + Ks * spec);
}

void main() {
  if (vWorld.y > uClipY) discard;       // opened pyramids lose their tip

  if (uMode == 1) {                      // the sun: just glowing texture
    fragColor = vec4(texture(uTexture, vTexCoord).rgb * uTint + vec3(0.4, 0.25, 0.05), 1.0);
    return;
  }

  vec3 V = normalize(uEye - vWorld);
  vec3 L = normalize(uSunPos - vWorld);

  if (uMode == 2) {                      // water: a mirror for the sky, with ripples and sun glitter
    float ring = length(vTexCoord - 0.5) * 2.0;
    vec3 n = normalize(vec3(0.05 * sin(ring * 30.0 - uTime * 2.0) * (vTexCoord.x - 0.5), 1.0, 0.05 * sin(ring * 30.0 - uTime * 2.0) * (vTexCoord.y - 0.5)) * vec3(8.0, 1.0, 8.0));
    float fresnel = pow(1.0 - max(dot(n, V), 0.0), 3.0);               // shallow viewing angles reflect more
    vec3 mirror = mix(uTint * 0.5, uSky, 0.6 + 0.4 * fresnel);         // mostly the sky's colour
    float glint = pow(max(dot(reflect(-L, n), V), 0.0), 120.0);
    float rim = smoothstep(1.0, 0.93, ring);                           // darker edge of the pond
    fragColor = vec4(mirror * (0.5 + 0.5 * rim) + uSunColor * glint * 2.0, 1.0);
    return;
  }

  // Tangent frame (T, B, N) and bump-mapped normal
  vec3 N = normalize(vNormal);
  vec3 T = normalize(vTangent - dot(vTangent, N) * N);
  vec3 B = cross(N, T);
  mat3 TBN = mat3(T, B, N);

  vec2 uv = vTexCoord * uTexScale;
  vec2 du = vec2(1.0 / float(textureSize(uTexture, 0).x), 0.0);
  vec2 dv = vec2(0.0, 1.0 / float(textureSize(uTexture, 0).y));
  float dhdu = (height(uv + du) - height(uv - du)) * 0.5;
  float dhdv = (height(uv + dv) - height(uv - dv)) * 0.5;
  vec3 n = normalize(vec3(-bumpScale * dhdu, -bumpScale * dhdv, 1.0));
  float rocky = uBlend * smoothstep(0.7, 1.6, vWorld.y);
  vec3 baseColor = mix(texture(uTexture, uv).rgb, texture(uTexture2, uv * 0.5).rgb, rocky) * uTint;

  if (!gl_FrontFacing) {                 // the inside of an opened pyramid glows
    fragColor = vec4(baseColor * 0.2 + uGlow * 1.5, 1.0);
    return;
  }

  N = normalize(TBN * n);
  vec3 color = baseColor * uAmbient                                                  // Ia·Ka
  + calculateLight(vec4(uSunPos, 1.0),  uSunColor,         N, V, baseColor, shadow())
  + calculateLight(vec4(uReflPos, 1.0), 1.1 * uReflColor,  N, V, baseColor, 1.0)   // the pond bounce is a 2nd point light
  + calculateLight(vec4(uMoonDir, 0.0), uMoonColor,        N, V, baseColor, 1.0);  // directional moonlight
  fragColor = vec4(color + uGlow, 1.0);
}
`;

// Shadow pass: only needs positions, we keep the depth
const DEPTH_VERTEX = `#version 300 es
in vec3 aPosition;
uniform mat4 uModel, uLightVP;
void main() { gl_Position = uLightVP * uModel * vec4(aPosition, 1.0); }
`;
const DEPTH_FRAGMENT = `#version 300 es
precision mediump float;
out vec4 c;
void main() { c = vec4(1.0); }
`;

// Stars: soft glowing round points
const POINT_VERTEX = `#version 300 es
in vec3 aPos;
in vec3 aInfo;                  // x = size in world units, y = brightness, z = 0 gold .. 1 white
uniform mat4 uViewProj;
uniform float uPixelScale;
out vec2 vInfo;
void main() {
  gl_Position = uViewProj * vec4(aPos, 1.0);
  gl_PointSize = max(1.0, aInfo.x * uPixelScale / gl_Position.w);
  vInfo = aInfo.yz;
}
`;
const POINT_FRAGMENT = `#version 300 es
precision mediump float;
in vec2 vInfo;
uniform vec3 uGold, uWhite;
out vec4 fragColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-r * r * 4.0) * vInfo.x * step(r, 1.0);
  fragColor = vec4(mix(uGold, uWhite, vInfo.y) * a, a);
}
`;

// Constellation lines and light beams
const LINE_VERTEX = `#version 300 es
in vec3 aPos;
uniform mat4 uViewProj;
void main() { gl_Position = uViewProj * vec4(aPos, 1.0); }
`;
const LINE_FRAGMENT = `#version 300 es
precision mediump float;
uniform vec4 uColor;
out vec4 fragColor;
void main() { fragColor = uColor; }
`;

// WebGL setup
const canvas = document.getElementById("glcanvas");
const gl = canvas.getContext("webgl2", { antialias: true });
if (!gl) document.body.insertAdjacentHTML("beforeend", "<h2 style='position:fixed;top:40%;left:30%'>WebGL2 is not available</h2>");

const ATTRIBUTES = { aPosition: 0, aNormal: 1, aTexCoord: 2, aTangent: 3, aPos: 0, aInfo: 1 };

function compile(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

// Returns { program, u } where u holds every uniform location by name
function createProgram(vsSource, fsSource) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vsSource));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fsSource));
  for (const name in ATTRIBUTES) gl.bindAttribLocation(program, ATTRIBUTES[name], name);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const u = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(program, i).name;
    u[name] = gl.getUniformLocation(program, name);
  }
  return { program, u };
}

const lit = createProgram(VERTEX_SHADER, FRAGMENT_SHADER);
const depthProg = createProgram(DEPTH_VERTEX, DEPTH_FRAGMENT);
const pointProg = createProgram(POINT_VERTEX, POINT_FRAGMENT);
const lineProg = createProgram(LINE_VERTEX, LINE_FRAGMENT);

function bindAttribute(name, data, size) {
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.vertexAttribPointer(ATTRIBUTES[name], size, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(ATTRIBUTES[name]);
}

function createMesh({ positions, normals, tangents, texCoords, indices }) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  bindAttribute("aPosition", positions, 3);
  bindAttribute("aNormal", normals, 3);
  bindAttribute("aTangent", tangents, 3);
  bindAttribute("aTexCoord", texCoords, 2);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  return { vao, count: indices.length };
}

function loadTexture(url) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([200, 180, 150, 255]));
  const image = new Image();
  image.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  };
  image.src = url;
  return texture;
}

const MESHES = {
  pyramid: createMesh(createPyramid()),
  cube: createMesh(createCube()),
  sphere: createMesh(createSphere(32))
};
const TEXTURES = {
  sand2: loadTexture(TEXTURE_DATA.sand2),
  sand: loadTexture(TEXTURE_DATA.sand),
  sandStone: loadTexture(TEXTURE_DATA.sandStone),
  stone: loadTexture(TEXTURE_DATA.stone),
  sun: loadTexture(TEXTURE_DATA.sun)
};

// Shadow map: a depth texture rendered from the sun
const SHADOW_SIZE = 1024;
const shadowTexture = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, shadowTexture);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
const shadowFbo = gl.createFramebuffer();
gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTexture, 0);
gl.bindFramebuffer(gl.FRAMEBUFFER, null);

// A dynamic buffer used for stars (points) and for lines
const dynamicVao = gl.createVertexArray();
const dynamicBuffer = gl.createBuffer();
gl.bindVertexArray(dynamicVao);
gl.bindBuffer(gl.ARRAY_BUFFER, dynamicBuffer);
gl.bufferData(gl.ARRAY_BUFFER, 4096 * 6 * 4, gl.DYNAMIC_DRAW);
gl.enableVertexAttribArray(0);
gl.enableVertexAttribArray(1);
gl.bindVertexArray(null);

gl.enable(gl.DEPTH_TEST);

// Game state
const FOV = Math.PI / 4;
const HORIZON_NIGHT = -0.4;     // sun below this height = night
const SUN_SPEED = 6.5;          // how fast the sun can follow the pointer (units / second)
// Difficulty: one value per level (Desert, Oasis, Canyon, Storm, Sky)
const OPEN_TIMES = [2, 2.5, 3, 3.5, 4];          // seconds of light a pyramid needs before it opens
const LIGHT_SHARE = [0.4, 0.4, 0.6, 0.6, 0.6];   // how much of the pyramid the light must reach
const DAY_TIMES = [75, 90, 100, 110, 130];       // seconds of daylight before the sun sets by itself
const CLOUD_COUNT = [0, 0, 0, 6, 0];             // clouds (drawn with the fluid) only exist in the Storm
const sealTime = () => OPEN_TIMES[S.level];
const WIN_FRACTION = 0.8;       // share of the stars that must reach their slots

const flock = new Flock();
const S = {
  state: "title",               // title | day | night | result
  level: 0, spec: null,
  objects: [], pyramids: [], groundMesh: null, water: null,
  sun: { x: 0, y: 4, tx: 0, ty: 4, speed: 0 },
  nightT: 0, nightClock: 0, winT: 0, won: false, finale: false,
  slots: [], cons: null, total: 0, clouds: [], beams: [],
  restored: [], time: 0, sunI: 1, cover: 0, wind: [0, 0],
  camYaw: 0, camPitch: 0, camZoom: 0, keyNight: false, message: ""
};
const groundCache = {};
const bgStars = Array.from({ length: 380 }, () => [(Math.random() - 0.5) * 38, 0.5 + Math.random() * 13.5, -12, 0.12 + Math.random() * 0.14, Math.random() * 6]);

// Camera
let view, projection, viewProj, eye;

function updateCamera() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const w = Math.floor(canvas.clientWidth * dpr), h = Math.floor(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w; canvas.height = h;
  }
  const cam = S.spec.camera;
  const aspect = canvas.width / canvas.height;
  const yaw = cam.yaw + S.camYaw, pitch = cam.pitch + S.camPitch;
  const dist = (cam.dist + S.camZoom) * Math.max(1, Math.min(2, 1.6 / aspect));   // narrow windows: step back so the whole sky still fits
  eye = [cam.target[0] + dist * Math.sin(yaw) * Math.cos(pitch), cam.target[1] + dist * Math.sin(pitch), cam.target[2] + dist * Math.cos(yaw) * Math.cos(pitch)];
  view = lookAt(eye, cam.target);
  projection = perspective(FOV, canvas.width / canvas.height, 0.1, 100);
  viewProj = multiply(projection, view);
}

// world point -> screen: u, v in 0..1 (v up) plus w (> 0 means in front of the camera)
function project(p) {
  const c = transformVec4(viewProj, [p[0], p[1], p[2], 1]);
  return { u: c[0] / c[3] * 0.5 + 0.5, v: c[1] / c[3] * 0.5 + 0.5, w: c[3] };
}

// pointer position on screen -> point on the plane the sun slides on (z = SUN_Z)
function pointerToSun(e) {
  const rect = canvas.getBoundingClientRect();
  const nx = (e.clientX - rect.left) / rect.width * 2 - 1, ny = 1 - (e.clientY - rect.top) / rect.height * 2;
  const inv = invert(viewProj);
  const near = transformVec4(inv, [nx, ny, -1, 1]), far = transformVec4(inv, [nx, ny, 1, 1]);
  const a = near.slice(0, 3).map(v => v / near[3]), b = far.slice(0, 3).map(v => v / far[3]);
  const t = (SUN_Z - a[2]) / (b[2] - a[2]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// Light blocking tests (the game rules use these; the shadow map is only for looks)
// Does the segment a->b cross the unit cube [-1,1]^3 (in the object's own space)?
function segmentHitsCube(a, b) {
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 3; k++) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-9) { if (Math.abs(a[k]) > 1) return false; continue; }
    let ta = (-1 - a[k]) / d, tb = (1 - a[k]) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

// ... or the unit sphere
function segmentHitsSphere(a, b) {
  const d = v3sub(b, a), c = v3dot(a, a) - 1;
  if (c < 0) return true;
  const B = v3dot(a, d), A = v3dot(d, d), disc = B * B - A * c;
  if (disc < 0) return false;
  const t = (-B - Math.sqrt(disc)) / A;
  return t >= 0 && t <= 1;
}

function lightBlocked(p0, p1) {
  for (const o of S.objects) {
    if (!o.occluder) continue;
    const a = transformPoint(o.inv, p0), b = transformPoint(o.inv, p1);
    if (o.mesh === "sphere" ? segmentHitsSphere(a, b) : segmentHitsCube(a, b)) return true;
  }
  return false;
}

const sunWorld = () => [S.sun.x, S.sun.y, SUN_Z];

// If the sun's reflection in the water can reach point p, return the spot on the water it bounces from
function reflectionPoint(p) {
  const w = S.water;
  if (!w || S.sun.y <= w.y) return null;
  const mirror = [S.sun.x, 2 * w.y - S.sun.y, SUN_Z];      // the sun's mirror image under the water
  if (p[1] <= w.y) return null;
  const t = (w.y - p[1]) / (mirror[1] - p[1]);
  const hit = v3add(p, v3scale(v3sub(mirror, p), t));
  if (Math.hypot(hit[0] - w.cx, hit[2] - w.cz) > w.r) return null;      // outside the round pond
  if (lightBlocked(p, hit) || lightBlocked(hit, sunWorld())) return null;
  return hit;
}

// Loading a level
const badgeBox = document.getElementById("badges");

function loadLevel(index) {
  const spec = LEVELS[index], built = spec.build();
  S.level = index; S.spec = spec;
  S.objects = built.objects.map(o =>({ ...o, inv: invert(o.model), axisLen: [0, 1, 2].map(k => Math.hypot(o.model[k * 4], o.model[k * 4 + 1], o.model[k * 4 + 2])) }));

  S.pyramids = built.pyramids.map((p, i) => {
    const w = p.size * 1.6, h = p.size * 1.4, [x, , z] = p.pos;
    return {
      ...p, index: i, w, h, progress: 0, open: false, openTime: 0, locked: false,
      model: multiply(translate(x, h / 2, z), scale(w, h, w)),
      samples: [
        [x, h * 0.8, z],
        [x + 0.18 * w, h * 0.45, z + 0.18 * w],
        [x - 0.18 * w, h * 0.45, z + 0.18 * w],
        [x + 0.18 * w, h * 0.45, z - 0.18 * w],
        [x - 0.18 * w, h * 0.45, z - 0.18 * w]
      ]
    };
  });

  if (!groundCache[index]) groundCache[index] = createMesh(createGround(60, 120, spec.ground, 24));
  S.groundMesh = groundCache[index];
  S.water = spec.water ? { ...spec.water, mesh: createMesh(createDisc(spec.water.cx, spec.water.cz, spec.water.r, spec.water.y)) } : null;

  S.total = spec.finale ? built.flocks.reduce((n, f) => n + f.n, 0) : built.pyramids.reduce((n, p) => n + p.boids, 0);
  S.cons = buildSlots(spec.constellation, S.total);
  S.slots = S.cons.slots;

  flock.reset();
  if (spec.finale) built.flocks.forEach((f, i) => flock.spawnWandering(f.home, f.n, i));

  S.sun = { x: spec.sunStart[0], y: spec.sunStart[1], tx: spec.sunStart[0], ty: spec.sunStart[1], speed: 0 };
  S.nightT = 0; S.nightClock = 0; S.winT = 0; S.won = false; S.finale = false; S.beams = []; S.keyNight = false;
  S.clouds = Array.from({ length: CLOUD_COUNT[index] }, (_, i) => ({ x: -9 + i * 18 / CLOUD_COUNT[index] + Math.random() * 2, y: 2.5 + Math.random() * 3.5, r: 2.4 + Math.random() * 0.8, dens: 1 }));   // big storm clouds
  S.dayClock = 0;
  S.camYaw = 0; S.camPitch = 0; S.camZoom = 0; S.cover = 0; S.wind = [0, 0]; S.sunI = 1;

  badgeBox.innerHTML = "";
  S.pyramids.forEach(p => {
    if (p.order !== undefined) {
      p.badge = document.createElement("div");
      p.badge.className = "badge";
      p.badge.textContent = ["I", "II", "III"][p.order];
      badgeBox.appendChild(p.badge);
    }
  });
  document.getElementById("fluidcanvas").style.display = spec.storm ? "" : "none";   // the fluid is only used in the Storm
  document.getElementById("fluidcanvas").classList.toggle("storm", !!spec.storm);   // storm: the fluid darkens the scene instead of glowing
  config.DENSITY_DISSIPATION = 0.3; config.VELOCITY_DISSIPATION = 1.2; config.CURL = 6;    // clouds linger and swirl slowly
  config.SHADING = false; config.BLOOM = false;   // library settings: shading and bloom make the fluid look shiny
  updateKeywords();
  clearFluid();
  hide(resultPanel);
}

// Input
let dragging = false;
canvas.addEventListener("pointerdown", e => {
  if (S.state !== "day") return;
  dragging = true; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = "grabbing";
  [S.sun.tx, S.sun.ty] = pointerToSun(e);
});
canvas.addEventListener("pointermove", e => {
  if (dragging) [S.sun.tx, S.sun.ty] = pointerToSun(e);
});
canvas.addEventListener("pointerup", () => {
  dragging = false;
  canvas.style.cursor = "grab";
});

document.addEventListener("keydown", e => {
  const step = 0.04;
  switch (e.key.toLowerCase()) {
    case "n": 
      if (S.state === "day") S.keyNight = true;
      break;
    case "r":
      if (S.state !== "title") {
        loadLevel(S.level);
        S.state = "day";
      }
      break;
    case "enter":
    case " ":
      if (S.state === "title") startGame();
      else if (S.state === "result" && S.winT > 1) resultButton.click();
      break;
    case "arrowleft":
      S.camYaw -= step;
      break;
    case "arrowright":
      S.camYaw += step;
      break;
    case "arrowup":
      S.camPitch = Math.min(0.3, S.camPitch + step);
      break;
    case "arrowdown":
      S.camPitch = Math.max(-0.2, S.camPitch - step);
      break;
    case "w":
      S.camZoom = Math.max(-3, S.camZoom - 0.3);
      break;
    case "s":
      S.camZoom = Math.min(4, S.camZoom + 0.3);
      break;
    case "1": case "2": case "3": case "4": case "5":
      if (S.state !== "title") {
        loadLevel(Number(e.key) - 1);
        S.state = "day";
      }
      break;   // shortcut for testing
    default: return;
  }
  e.preventDefault();
});

// Screens
const $ = id => document.getElementById(id);
const startScreen = $("startScreen"), resultPanel = $("resultPanel"), resultButton = $("resultButton");
const hide = el => el.classList.add("hidden"), show = el => el.classList.remove("hidden");

function startGame() {
  hide(startScreen);
  S.restored = [];
  loadLevel(0);
  S.state = "day";
}
$("startButton").addEventListener("click", startGame);

function showResult(title, text, button, onClick) {
  $("resultTitle").textContent = title; $("resultText").textContent = text;
  resultButton.textContent = button; resultButton.onclick = onClick;
  show(resultPanel);
}

// Fluid helpers (splat comes from the fluid library)
function fluidAt(p, dx, dy, r, g, b) {
  if (!S.spec.storm) return;
  const s = project(p);
  if (s.w > 0) splat(s.u, s.v, dx, dy, { r, g, b });
}

// Update
function windAt(pos) {
  if (!S.spec.storm) return [0, 0, 0];
  return [S.wind[0] * (1 + 0.5 * Math.sin(pos[1] * 1.3 + S.time * 2)), 0.5 * Math.sin(S.time * 1.7 + pos[0]), 0];
}

function updateSun(dt) {
  const sun = S.sun;
  const dx = sun.tx - sun.x, dy = sun.ty - sun.y, d = Math.hypot(dx, dy);
  const step = Math.min(d, SUN_SPEED * dt);
  if (d > 0) { sun.x += dx / d * step; sun.y += dy / d * step; }
  sun.x = Math.max(SUN_BOUNDS.xMin, Math.min(SUN_BOUNDS.xMax, sun.x));
  sun.y = Math.max(SUN_BOUNDS.yMin, Math.min(SUN_BOUNDS.yMax, sun.y));
  sun.speed = step / dt;
}

function updateClouds(dt) {
  S.wind = S.spec.storm ? [1.1 + 0.9 * Math.sin(S.time * 0.5) + 0.5 * Math.sin(S.time * 1.9), 0] : [0.5, 0];
  S.cover = 0;
  for (const c of S.clouds) {
    c.x += S.wind[0] * 0.2 * dt;                // slow drift
    const d = Math.hypot(S.sun.x - c.x, S.sun.y - c.y);
    if (d < c.r) S.cover = Math.max(S.cover, Math.min(1, c.dens * (1 - d / c.r) * 2.5));
    if (d < c.r * 1.1 && S.sun.speed < 0.7) c.dens = Math.max(0, c.dens - 0.12 * dt);   // a steady sun burns the cloud away
    if (c.x > 12) { c.x = -12; c.y = 2 + Math.random() * 4; c.dens = 1; }
    // draw the cloud as grey dye in the fluid
    config.SPLAT_RADIUS = 0.6;
    for (const side of [-0.5, 0, 0.5]) fluidAt([c.x + side * c.r, c.y, SUN_Z + 1], S.wind[0] * 8, 0, 0.012 * c.dens, 0.012 * c.dens, 0.012 * c.dens);   // dense dye = dark cloud (see the CSS)
    config.SPLAT_RADIUS = 0.1;
  }
  // wind: push the fluid around a little so it visibly swirls (storm only)
  if (S.spec.storm) fluidAt([(Math.random() - 0.5) * 16, 2 + Math.random() * 6, SUN_Z + 1], S.wind[0] * 12, (Math.random() - 0.5) * 20, 0, 0, 0);
}

function updatePyramids(dt, sunPos) {
  S.beams = [];
  for (const p of S.pyramids) {
    p.reflShare = 0;
    p.locked = p.order !== undefined && S.pyramids.some(q => q.order !== undefined && q.order < p.order && !q.open);
    if (p.open) continue;
    let reached = 0, viaWater = 0, hitSum = [0, 0, 0];
    for (const s of p.samples) {
      if (!lightBlocked(s, sunPos)) {
        reached++;
        continue;
      }
      const hit = reflectionPoint(s);
      if (hit) {
        reached++;
        viaWater++;
        hitSum = v3add(hitSum, hit);
        if (S.beams.length < 12) S.beams.push([hit, s]);
      }
    }
    p.reflShare = viaWater / p.samples.length;                       // how much of the pyramid the pond is lighting
    p.reflHit = viaWater ? v3scale(hitSum, 1 / viaWater) : [0, 0, 0];   // the spot on the pond the light comes from
    const lighting = S.sunI > 0.5 && reached / p.samples.length >= LIGHT_SHARE[S.level] && !p.locked;
    p.progress = lighting ? p.progress + dt : Math.max(0, p.progress - dt * 1.2);
    if (p.progress >= sealTime()) openPyramid(p);
  }
}

function openPyramid(p) {
  p.open = true; p.openTime = S.time;
  const apex = [p.pos[0], p.h * 0.8, p.pos[2]];
  flock.spawnBurst(apex, p.boids, p.index, p.emitDir || [0, 1, 0], !!S.spec.driftingStars);
}

function beginNight() {
  S.state = "night"; S.nightClock = 0; dragging = false;
  S.sun.tx = S.sun.x; S.sun.ty = -4;       // the sun sets
  flock.beginNight(S.slots);
}

function finishNight() {
  const settled = flock.count("settled"), need = Math.ceil(S.total * WIN_FRACTION);
  S.state = "result"; S.winT = 0;
  if (settled >= need) {
    S.won = true;
    if (!S.restored.includes(S.spec.constellation.shape)) S.restored.push(S.spec.constellation.shape);
    S.finale = !!S.spec.finale;
    const last = S.level === LEVELS.length - 1;
    setTimeout(() => showResult(S.cons.name + " restored", S.spec.story + `  (${settled} of ${S.total} stars)`,
      last ? "Play again" : "Next level", () => { if (last) startGame(); else { loadLevel(S.level + 1); S.state = "day"; } }), S.finale ? 4500 : 2200);
  } else {
    S.won = false;
    const why = flock.boids.length === 0 ? "No pyramid was opened." : `Only ${settled} of ${S.total} stars reached the sky. Open every pyramid and press N when all the stars are free.`;
    setTimeout(() => showResult("The sky stays dark", why, "Try again", () => { loadLevel(S.level); S.state = "day"; }), 1800);
  }
}

function update(dt) {
  S.time += dt;
  const sunPos = sunWorld();

  if (S.state === "day") {
    S.dayClock += dt;
    const left = DAY_TIMES[S.level] - S.dayClock;
    if (left < 15) S.sun.ty = Math.min(S.sun.ty, 7.5 * Math.max(0, left) / 15 - 1.5);   // the last 15 seconds: sunset
    if (left <= 0) S.keyNight = true;
    updateSun(dt);
    updateClouds(dt);
    S.sunI = Math.max(0, Math.min(1, (S.sun.y + 0.2) / 2)) * (1 - S.cover);
    updatePyramids(dt, sunPos);
    if (S.keyNight || S.sun.y < HORIZON_NIGHT) beginNight();
  } else if (S.state === "night") {
    updateSun(dt);
    S.nightT = Math.min(1, S.nightT + dt / 2.5);
    S.nightClock += dt;
    S.sunI = 0;
    const flying = flock.count("night");
    if ((S.nightClock > 3 && flying === 0) || S.nightClock > 18) finishNight();
  } else if (S.state === "result") {
    S.winT += dt;
    S.sunI = 0;
  }

  if (S.state !== "title") {
    flock.update(dt, {
      attractor: [S.sun.x, S.sun.y, SUN_Z + 1], time: S.time, obstacles: S.objects.filter(o => o.obstacle),
      groundHeight: S.spec.ground, water: S.water ? { center: S.water.center, radius: S.water.radius } : null,
      windAt, slots: S.slots, driftTo: S.spec.driftingStars ? [0, 6, SLOT_Z] : null
    });
  }

}

// Drawing
function mixColor(a, b, t) { return a.map((v, i) => v + (b[i] - v) * t); }

function skyColor() {
  const h = S.sun.y;
  let c = mixColor(PALETTE.skyNight, PALETTE.skyDusk, smoothstep(-1.5, 0.8, h));
  c = mixColor(c, PALETTE.skyDay, smoothstep(1.2, 4.5, h));
  c = mixColor(c, PALETTE.skyDay.map(v => v * 0.5), S.cover * 0.6);          // storm clouds darken the sky
  return mixColor(c, PALETTE.skyNight, S.nightT);
}

function drawMesh(mesh, model) {
  gl.uniformMatrix4fv(lit.u.uModel, false, model);
  gl.bindVertexArray(mesh.vao);
  gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
}

function setMaterial(texture, tint, glow = [0, 0, 0], texScale = [1, 1], mode = 0, clipY = 1e9) {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform3fv(lit.u.uTint, tint);
  gl.uniform3fv(lit.u.uGlow, glow);
  gl.uniform2fv(lit.u.uTexScale, texScale);
  gl.uniform1i(lit.u.uMode, mode);
  gl.uniform1f(lit.u.uClipY, clipY);
}

function pyramidGlow(p) {
  if (p.open) {
    const age = S.time - p.openTime;
    return PALETTE.star.map(v => v * Math.exp(-age * 1.2)); // Allows for glow decay after tip lift off
  }
  return PALETTE.star.map(v => v * 0.5 * p.progress / sealTime());
}

function drawShadowMap(lightVP) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
  gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.useProgram(depthProg.program);
  gl.uniformMatrix4fv(depthProg.u.uLightVP, false, lightVP);
  const draw = (mesh, model) => {
    gl.uniformMatrix4fv(depthProg.u.uModel, false, model);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  };
  for (const o of S.objects) if (o.occluder) draw(MESHES[o.mesh], o.model);
  for (const p of S.pyramids) draw(MESHES.pyramid, p.model);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

// Star points: a flat list of [x, y, z, size, brightness, whiteness]
let pointList = [];
const addPoint = (p, size, bright, white = 0) => pointList.push(p[0], p[1], p[2], size, bright, white);

function drawPoints(pixelScale) {
  gl.useProgram(pointProg.program);
  gl.uniformMatrix4fv(pointProg.u.uViewProj, false, viewProj);
  gl.uniform1f(pointProg.u.uPixelScale, pixelScale);
  gl.uniform3fv(pointProg.u.uGold, PALETTE.star);
  gl.uniform3fv(pointProg.u.uWhite, PALETTE.starWhite);
  gl.bindVertexArray(dynamicVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, dynamicBuffer);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(pointList));
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  gl.drawArrays(gl.POINTS, 0, pointList.length / 6);
}

function drawLines(vertices, color) {
  if (!vertices.length) return;
  gl.useProgram(lineProg.program);
  gl.uniformMatrix4fv(lineProg.u.uViewProj, false, viewProj);
  gl.uniform4fv(lineProg.u.uColor, color);
  gl.bindVertexArray(dynamicVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, dynamicBuffer);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(vertices.flat()));
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
  gl.disableVertexAttribArray(1);
  gl.drawArrays(gl.LINES, 0, vertices.length);
  gl.enableVertexAttribArray(1);
}

function constellationLines(cons) { 
  return cons.edges.flatMap(([a, b]) => [cons.verts[a], cons.verts[b]]); 
}

function render() {
  updateCamera();
  const sunPos = sunWorld();
  const intensity = S.sunI;

  // 1. shadow map from the sun's point of view
  const lightVP = multiply(perspective(Math.PI * 0.62, 1, 0.5, 50), lookAt(sunPos, [0, 1, -2]));
  if (intensity > 0.01) drawShadowMap(lightVP);

  // 2. the scene
  gl.viewport(0, 0, canvas.width, canvas.height);
  const sky = skyColor();
  gl.clearColor(sky[0], sky[1], sky[2], 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.disable(gl.BLEND);
  gl.depthMask(true);

  gl.useProgram(lit.program);
  gl.uniformMatrix4fv(lit.u.uView, false, view);
  gl.uniformMatrix4fv(lit.u.uProjection, false, projection);
  gl.uniformMatrix4fv(lit.u.uLightVP, false, lightVP);
  gl.uniform3fv(lit.u.uSunPos, sunPos);
  gl.uniform3fv(lit.u.uSunColor, [intensity, intensity * 0.93, intensity * 0.82]);
  gl.uniform3fv(lit.u.uAmbient, mixColor(PALETTE.ambientNight, PALETTE.ambientDay, Math.max(0, 1 - S.nightT) * smoothstep(-1, 2, S.sun.y)));
  gl.uniform3fv(lit.u.uEye, eye);
  gl.uniform3fv(lit.u.uSky, mixColor(sky, [1, 1, 1], 0.08));
  gl.uniform1f(lit.u.uTime, S.time);
  gl.uniform1i(lit.u.uTexture, 0);
  gl.uniform1i(lit.u.uShadowMap, 1);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, shadowTexture);
  gl.uniform3fv(lit.u.uMoonDir, [-0.3, 0.8, 0.5]);
  gl.uniform3fv(lit.u.uMoonColor, [0.10, 0.14, 0.28].map(v => v * S.nightT));
  gl.uniform1i(lit.u.uTexture2, 2);
  gl.activeTexture(gl.TEXTURE2); 
  gl.bindTexture(gl.TEXTURE_2D, TEXTURES.sand2);  

  gl.uniform1f(lit.u.uBlend, 0);   //default for everything else
  setMaterial(S.spec.groundTex === "stone" ? TEXTURES.stone : TEXTURES.sand, S.spec.groundTex === "stone" ? PALETTE.stone : PALETTE.sand);
  gl.uniform1f(lit.u.uBlend, S.spec.groundTex === "sand" ? 1 : 0);   // ground only
  drawMesh(S.groundMesh, translate(0, 0, 0));
  gl.uniform1f(lit.u.uBlend, 0);   //reset for water, rocks, pyramids, sun
  
  if (S.water) { setMaterial(TEXTURES.sand, PALETTE.water, [0, 0, 0], [1, 1], 2); drawMesh(S.water.mesh, translate(0, 0, 0)); }
  gl.uniform3fv(lit.u.uReflColor, [0, 0, 0]);
  for (const o of S.objects) {
    setMaterial(TEXTURES[o.tex], PALETTE.stone, [0, 0, 0], o.texScale || [1, 1]);
    drawMesh(MESHES[o.mesh], o.model);
  }
  for (const p of S.pyramids) {
    const charging = !p.open && p.progress > 0;
    const age = p.open ? S.time - p.openTime : 0;
    const breakT = p.open ? age / 0.55 : 0; // tip lifts over ~0.55s as stars emerge
    const shakeAmt = charging ? 0.03 : (p.open && breakT < 1 ? 0.06 * (1 - breakT) : 0);
    const shake = shakeAmt
      ? translate((Math.random() - 0.5) * shakeAmt, 0, (Math.random() - 0.5) * shakeAmt)
      : translate(0, 0, 0);
    const tint = p.locked ? PALETTE.sand.map(v => v * 0.55) : PALETTE.sand;
    const pond = Math.min(1, p.reflShare * 1.6) * S.sunI;            // 0 when the pond is not lighting this pyramid
    const glow = pyramidGlow(p).map((v, i) => v + [0.25, 0.4, 0.6][i] * pond);
    gl.uniform3fv(lit.u.uReflPos, p.reflHit || [0, 0, 0]);
    gl.uniform3fv(lit.u.uReflColor, [0.8 * pond, 0.95 * pond, 1.2 * pond]);

    // Base / seal body: tip clipped once opened
    const cutY = p.h * 0.72;
    setMaterial(TEXTURES.sandStone, tint, glow, [1, 1], 0, p.open ? cutY : 1e9);
    drawMesh(MESHES.pyramid, multiply(shake, p.model));

    // Tip lifts off when the seal breaks (synced with star burst via openTime)
    if (p.open && breakT < 1.25) {
      const tipH = p.h * 0.28;
      const tipW = p.w * 0.28;
      const lift = breakT * 1.1;
      const tipFade = breakT > 1 ? 1 - (breakT - 1) / 0.25 : 1;
      const tipModel = multiply(
        translate(p.pos[0], cutY + tipH / 2 + lift, p.pos[2]),
        scale(tipW * tipFade, tipH * tipFade, tipW * tipFade)
      );
      setMaterial(TEXTURES.sandStone, tint, glow.map(v => v * tipFade), [1, 1], 0, 1e9);
      drawMesh(MESHES.pyramid, multiply(shake, tipModel));
    }
  }
  gl.uniform3fv(lit.u.uReflColor, [0, 0, 0]);
  if (S.state !== "night" || S.sun.y > -1) {
    setMaterial(TEXTURES.sun, PALETTE.sunTint, [0, 0, 0], [1, 1], 1);
    drawMesh(MESHES.sphere, multiply(translate(...sunPos), scale(0.55, 0.55, 0.55)));
  }

  // 3. glowing things are added on top (additive blending, no depth writes)
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.depthMask(false);

  const pixelScale = canvas.height / (2 * Math.tan(FOV / 2));
  pointList = [];
  if (S.sun.y > -1 && S.nightT < 1) addPoint(sunPos, 3.2, 0.55 * (1 - S.nightT) * (1 - 0.6 * S.cover), 0.3);   // sun glow
  for (const b of flock.boids) {
    if (b.mode === "lost") { addPoint(b.pos, 0.3, Math.max(0, b.fade) * 0.8); continue; }
    const tw = (0.8 + 0.2 * Math.sin(S.time * 5 + b.twinkle)) * (0.35 + 0.65 * b.energy);
    if (b.mode === "settled") addPoint(b.pos, 0.34 + 0.08 * tw + (S.won ? 0.12 : 0), 1.0, 0.7);
    else addPoint(b.pos, b.mode === "wander" ? 0.25 : 0.3, tw, b.mode === "night" ? 0.5 : 0.15);
  }
  // constellations restored in earlier levels shine at the sides of the sky at night
  if (!S.spec.finale && S.nightT > 0.3) {
    for (const key of S.restored) {
      if (key === S.spec.constellation.shape) continue;
      const c = buildSlots({ shape: key, center: SKY_POS[key], scale: [1.1, 0.9] }, 14);
      c.slots.forEach(p => addPoint(p, 0.22, 0.8 * S.nightT, 0.6));
    }
  }
  if (S.finale) for (const s of bgStars) addPoint([s[0], s[1], s[2]], s[3], Math.min(1, S.winT / 3) * (0.5 + 0.5 * Math.sin(S.time * 2 + s[4])), 0.6);
  for (const b of S.beams) { addPoint(b[0], 1.0, 0.9, 1); addPoint(b[1], 0.6, 0.9, 1); }   // beam start (on the pond) and end (on the pyramid)
  if (pointList.length) drawPoints(pixelScale);

  // constellation lines appear as stars settle, and fully on a win
  const progress = Math.min(1, flock.count("settled") / Math.max(1, S.total * WIN_FRACTION));
  if (S.state === "night" || S.state === "result") drawLines(constellationLines(S.cons), [0.25 * progress, 0.2 * progress, 0.1 * progress, 1]);
  if (S.beams.length) drawLines(S.beams.flatMap(b => b), [0.55, 0.75, 1.0, 1]);   // the sun's reflection travelling from the water to a pyramid

  gl.depthMask(true);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
}

// HUD
function updateHud() {
  const spec = S.spec;
  const left = Math.max(0, Math.ceil(DAY_TIMES[S.level] - S.dayClock));
  $("levelLabel").textContent = `Level ${S.level + 1} of ${LEVELS.length}: ${spec.name}` + (S.state === "day" ? `   \u2600 ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "");
  $("hintLabel").textContent = S.state === "day" ? spec.hint : "";

  let status = "";
  if (S.state === "day") {
    const charging = S.pyramids.find(p => !p.open && p.progress > 0);
    const locked = S.pyramids.find(p => p.locked);
    if (charging) status = `The seal is breaking... ${Math.round(charging.progress / sealTime() * 100)}%`;
    else if (spec.driftingStars && flock.boids.some(b => b.mode === "wander")) status = "The stars are drifting up. Bring the sun close to collect them";
    else if (spec.finale) status = "Bring the sun close to each wandering flock";
    else if (S.cover > 0.5) status = "Clouds are swallowing the light. Hold the sun still to burn them away";
    else if (locked && S.pyramids.every(p => p.open || p.locked)) status = "Open the pyramids in order: I, then II";
    else if (S.pyramids.every(p => p.open)) status = "All stars freed. Press N for night";
    else status = "Drag the sun. Light the pyramid for 2 seconds";
  } else if (S.state === "night") status = "Night falls... the stars find their places";
  else if (S.state === "result") status = S.won ? S.cons.name : "";
  $("statusLabel").textContent = status;

  const freed = flock.boids.filter(b => b.mode !== "wander").length, settled = flock.count("settled");
  $("starLabel").innerHTML = S.state === "day" || S.state === "title"
    ? `Stars freed: ${freed} / ${S.total}`
    : `In the sky: ${settled} / ${S.total}`;

  for (const p of S.pyramids) {
    if (!p.badge) continue;
    const s = project([p.pos[0], p.h + 0.5, p.pos[2]]);
    p.badge.style.left = s.u * 100 + "vw"; p.badge.style.top = (1 - s.v) * 100 + "vh";
    p.badge.style.opacity = p.open || S.state !== "day" ? 0 : 1;
  }
}

// Main loop
loadLevel(0);   // the first level is drawn behind the start screen
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);          // schedule the next frame first so one error cannot stop the game
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  updateCamera();                        // update() projects points to the screen, so the camera comes first
  update(dt);
  render();
  updateHud();
}
requestAnimationFrame(frame);

window.__game = {
  S,
  flock,
  loadLevel,
  openPyramid,
  beginNight,
  lightBlocked,
  reflectionPoint,
  sunWorld
};   // handy in the browser console for testing
})();
