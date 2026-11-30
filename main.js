const VERTEX_SHADER = `#version 300 es
in vec3 aPosition;
in vec3 aNormal;
in vec3 aTangent;
in vec2 aTexCoord;

uniform mat4 uModelView;
uniform mat4 uProjection;

out vec3 vPosition;
out vec3 vNormal;
out vec3 vTangent;
out vec2 vTexCoord;

void main() {
  vec4 p = uModelView * vec4(aPosition, 1.0);
  vPosition = p.xyz;

  // Inverse transpose for potential non-uniform scalings
  mat3 mv = mat3(uModelView);
  vNormal = transpose(inverse(mv)) * aNormal;


  vTangent = mv * aTangent;
  vTexCoord = aTexCoord;
  gl_Position = uProjection * p;
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;

in vec3 vPosition;
in vec3 vNormal;
in vec3 vTangent;
in vec2 vTexCoord;

uniform vec3 uLightPos;
uniform sampler2D uTexture;
uniform int uMapping;  // 0 = bump mapping, 1 = normal mapping
uniform int uIsSun;    // 1 = emissive sun sphere, 0 = standard lit object
uniform float uLightIntensity;

out vec4 fragColor;

const float bumpScale = 3.0;

// convert RGB to luminance (Rec._601 standard, https://en.wikipedia.org/wiki/Rec._601)
// or you can use a height map texture
float height(vec2 uv) {
  vec3 c = texture(uTexture, uv).rgb;
  return 1.0 - dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  // Tangent frame (T, B, N)
  vec3 N = normalize(vNormal);
  vec3 T = normalize(vTangent - dot(vTangent, N) * N);
  vec3 B = cross(N, T);
  mat3 TBN = mat3(T, B, N);

  vec3 baseColor;
  vec3 n;

  if (uMapping == 0) {
    // Bump mapping: tilt the normal against the gradient of the height field
    vec2 du = vec2(1.0 / float(textureSize(uTexture, 0).x), 0.0);
    vec2 dv = vec2(0.0, 1.0 / float(textureSize(uTexture, 0).y));
    float dhdu = (height(vTexCoord + du) - height(vTexCoord - du)) * 0.5;
    float dhdv = (height(vTexCoord + dv) - height(vTexCoord - dv)) * 0.5;
    n = normalize(vec3(-bumpScale * dhdu, -bumpScale * dhdv, 1.0));
    baseColor = texture(uTexture, vTexCoord).rgb;
  } else {
    // Normal mapping: the texture stores the tangent-space normal in [0, 1]
    n = normalize(texture(uTexture, vTexCoord).rgb * 2.0 - 1.0);
    baseColor = vec3(0.85, 0.65, 0.3);
  }
  if (uIsSun == 1) {
    vec3 sunTex = texture(uTexture, vTexCoord).rgb;
    // Emissive glow so the sun is bright all around and never self-shadows
    fragColor = vec4(sunTex * vec3(1.4, 1.15, 0.8) + vec3(0.4, 0.25, 0.05), 1.0);
    return;
  }

  vec3 lightcolor = vec3(1.0, 1.0, 1.0) * uLightIntensity;
  vec3 Ka = (0.1 + 0.1 * uLightIntensity) * baseColor;
  vec3 Kd = 0.8 * baseColor * lightcolor;
  vec3 Ks = vec3(0.5) * lightcolor;
  float shininess = 32.0;

  N = normalize(TBN * n);
  vec3 L = normalize(uLightPos - vPosition);
  vec3 V = normalize(-vPosition);
  vec3 R = reflect(-L, N);

  float diff = max(dot(N, L), 0.0);
  float spec = pow(max(dot(V, R), 0.0), shininess);

  fragColor = vec4(Ka + Kd * diff + Ks * spec, 1.0);
}
`;

// WebGL setup
const canvas = document.getElementById("glcanvas");
const gl = canvas.getContext("webgl2");

function compile(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

const ATTRIBUTES = { aPosition: 0, aNormal: 1, aTexCoord: 2, aTangent: 3 };

function createProgram(vsSource, fsSource) {
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSource));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSource));
  for (const name in ATTRIBUTES) gl.bindAttribLocation(prog, ATTRIBUTES[name], name);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  return prog;
}

// Shader editors
const vertEditor = document.getElementById("vertEditor");
const fragEditor = document.getElementById("fragEditor");
const shaderError = document.getElementById("shaderError");
vertEditor.value = VERTEX_SHADER;
fragEditor.value = FRAGMENT_SHADER;

let program, uModelView, uProjection, uLightPos, uMapping, uIsSun, uLightIntensity;

function updateProgram() {
  try {
    const prog = createProgram(vertEditor.value, fragEditor.value);
    gl.deleteProgram(program);
    program = prog;
    gl.useProgram(program);
    uModelView = gl.getUniformLocation(program, "uModelView");
    uProjection = gl.getUniformLocation(program, "uProjection");
    uLightPos = gl.getUniformLocation(program, "uLightPos");
    uMapping = gl.getUniformLocation(program, "uMapping");
    uIsSun = gl.getUniformLocation(program, "uIsSun");
    uLightIntensity = gl.getUniformLocation(program, "uLightIntensity");
    gl.uniform1i(gl.getUniformLocation(program, "uTexture"), 0);
    shaderError.textContent = "";
  } catch (e) {
    shaderError.textContent = e.message.replace(/\0/g, "");
  }
}
updateProgram();
vertEditor.addEventListener("input", updateProgram);
fragEditor.addEventListener("input", updateProgram);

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

const pyramidMesh = createMesh(createPyramid());
const canyonMesh = createMesh(createCube());
const rockMesh = createMesh(createSphere());
const sunMesh = createMesh(createSphere());

function loadTexture(url, color = [128, 128, 255, 255]) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(color));

  const image = new Image();
  image.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);  // images start at the top row, texture coordinates at the bottom
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  };
  image.src = url;
  return texture;
}

const sandBrickTexture = loadTexture("sandBrick.jpg");
const canyonTexture = loadTexture("canyonStone.avif");
const sunTexture = loadTexture("sun.jpg", [255, 255, 255, 255]);

const BUMP_MAPPING = 0, NORMAL_MAPPING = 1;
const objects = [
  { name: "pyramid1", mesh: pyramidMesh, texture: sandBrickTexture, mapping: BUMP_MAPPING, offset: [-1.5, -1.5, 0], scene: 3 },
  { name: "pyramid2", mesh: pyramidMesh, texture: sandBrickTexture, mapping: BUMP_MAPPING, offset: [1.5, -1.5, 0], scene: 3 },
  { name: "canyon1", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [-3.75, 0, 0], scene: 3 },
  { name: "canyon2", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [3.75, 0, 0], scene: 3 },
  { name: "canyon3", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [-4, 0, 0], scene: 3 },
  { name: "canyon4", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [4, 0, 0], scene: 3 },
  { name: "canyon5", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [-4, -1, -0.25], scene: 3 },
  { name: "canyon6", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [4, -1, -1], scene: 3 },
  { name: "canyon7", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [-3, -1, 1], scene: 3 },
  { name: "canyon8", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [3, -1, 1], scene: 3 },
  { name: "canyon9", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [-3, 2, -1], scene: 3 },
  { name: "canyon10", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [3, 2, -1], scene: 3 },
  { name: "rock1", mesh: rockMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [0, -1, 0], scene: 3 },
  { name: "rock2", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [0, -1.5, 0], scene: 3 },
  { name: "ground", mesh: canyonMesh, texture: canyonTexture, mapping: BUMP_MAPPING, offset: [0, -3, 0], scene: 3 },
  { name: "sun", mesh: sunMesh, texture: sunTexture, mapping: BUMP_MAPPING, offset: [Math.sin(0) * 3, Math.cos(0) * 2, -5], scene: 3 },
];

gl.enable(gl.DEPTH_TEST);
gl.clearColor(0, 0, 0, 1);
const projection = perspective(Math.PI / 4, canvas.width / canvas.height, 0.1, 100);
let lightWorld = [0, 2, 0];
let currentScene = 3;

// Interactive controls
let pitch = 0, yaw = -0.5;      // mouse drag
let camX = 0, camY = 0, camZ = -7;      // arrow keys, w, s
let sliderAngle = 0, timeAngle = 0;     // degrees
let spinning = false, spinAngle = 0;    // Start/Stop button

// let mouseDown = false, lastX, lastY;
// canvas.addEventListener("mousedown", e => { mouseDown = true; lastX = e.clientX; lastY = e.clientY; });
// window.addEventListener("mouseup", () => mouseDown = false);
// window.addEventListener("mousemove", e => {
//   if (!mouseDown) return;
//   yaw += (e.clientX - lastX) * 0.01;
//   pitch += (e.clientY - lastY) * 0.01;
//   lastX = e.clientX; lastY = e.clientY;
// });
canvas.addEventListener("pointerdown", e => canvas.setPointerCapture(e.pointerId));
canvas.addEventListener("pointermove", e => {
  if (!canvas.hasPointerCapture(e.pointerId)) return;
  yaw -= e.movementX * 0.01;
  pitch = Math.min(1.4, Math.max(-0.2, pitch + e.movementY * 0.01));
});

document.addEventListener("keydown", e => {
  if (e.target === vertEditor || e.target === fragEditor) return;
  const step = 0.2;
  switch (e.key) {
    case "ArrowUp":
      camY -= step;
      if (camY < -2) camY = -2;
      break;
    case "ArrowDown":
      camY += step;
      if (camY > 1) camY = 1;
      break;
    case "ArrowLeft":
      camX += step;
      if (camX > 2) camX = 2;
      break;
    case "ArrowRight":
      camX -= step;
      if (camX < -2) camX = -2;
      break;
    case "w":
      camZ += step;
      if (camZ > -5) camZ = -5;
      break;
    case "s":
      camZ -= step;
      if (camZ < -9) camZ = -9;
      break;
    case "a":
      currentScene--;
      if (currentScene < 3) camZ = 3; // locked at canyon temporrily
      break;
    case "d":
      currentScene++;
      if (currentScene > 3) currentScene = 3; // locked at canyon temporrily
      break;
    default: return;
  }
  e.preventDefault();
});

const axisSelect = document.getElementById("axisSelect");
document.getElementById("slider").addEventListener("input", e => {
  sliderAngle = Number(e.target.value);
  document.getElementById("sliderValue").textContent = sliderAngle;
});
document.getElementById("daySlider").addEventListener("input", e => {
  timeAngle = Number(e.target.value);
  document.getElementById("daySliderValue").textContent = timeAngle;
});
document.getElementById("spinButton").addEventListener("click", () => spinning = !spinning);
document.getElementById("resetButton").addEventListener("click", () => {
  timeAngle = 0;
  document.getElementById("daySlider").value = timeAngle;
  document.getElementById("daySliderValue").textContent = timeAngle;
  camX = 0, camY = 0, camZ = -7;
  pitch = 0, yaw = -0.5;
  if (spinning == true) {
    spinning = !spinning;
  }
});

// Render loop
let lastTime = 0;
function render(time) {
  const t = time / 1000;
  if (spinning) spinAngle += t - lastTime;
  lastTime = t;
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  lightWorld = [Math.sin(timeAngle/230) * 4, Math.cos(timeAngle/230) * 2 - 1, -5];
  // Normalize sun elevation: -1 (midnight) to +1 (noon)
  const sunHeight = Math.max(-1, Math.min(1, lightWorld[1] / 2));

  // Sky color palettes: Night -> Sunset -> Day
  const nightSky  = [0.03, 0.05, 0.12];
  const sunsetSky = [0.85, 0.42, 0.22];
  const daySky    = [0.45, 0.72, 0.95];

  let skyR, skyG, skyB;
  if (sunHeight >= 0) {
    // Blend Sunset (0) -> Day (+1)
    const f = Math.pow(sunHeight, 0.6);
    skyR = sunsetSky[0] + (daySky[0] - sunsetSky[0]) * f;
    skyG = sunsetSky[1] + (daySky[1] - sunsetSky[1]) * f;
    skyB = sunsetSky[2] + (daySky[2] - sunsetSky[2]) * f;
  } else {
    // Blend Night (-1) -> Sunset (0)
    const f = Math.max(0, 1 + sunHeight * 1.5);
    skyR = nightSky[0] + (sunsetSky[0] - nightSky[0]) * f;
    skyG = nightSky[1] + (sunsetSky[1] - nightSky[1]) * f;
    skyB = nightSky[2] + (sunsetSky[2] - nightSky[2]) * f;
  }
  gl.clearColor(skyR, skyG, skyB, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  // Smoothly dim sunlight as the sun dips below the horizon
  const intensity = Math.max(0.05, Math.min(1.0, (sunHeight + 0.2) / 0.5));
  gl.uniform1f(uLightIntensity, intensity);

  const cameraOrbit = multiply(rotateX(pitch), rotateY(-yaw-.5));
  const view = multiply(translate(camX, camY, camZ), cameraOrbit);
  gl.uniformMatrix4fv(uProjection, false, projection);
  gl.uniform3fv(uLightPos, transformPoint(view, lightWorld));

  // const axisRotation = ROTATE[axisSelect.value](sliderAngle * Math.PI / 180 + spinAngle);
  // const rotation = multiply(multiply(rotateY(yaw), rotateX(pitch)), axisRotation);

  // const rotation = multiply(multiply(rotateY(0), rotateX(0)), axisRotation);
  const rotation = ROTATE[axisSelect.value](sliderAngle * Math.PI / 180 + spinAngle);

  gl.activeTexture(gl.TEXTURE0);
  for (const { name, mesh, texture, mapping, offset, scene } of objects) {
    gl.uniform1i(uIsSun, 0);
    if (currentScene == scene) {
      if(name === "canyon1" || name === "canyon2") {
        gl.uniformMatrix4fv(uModelView, false, multiply(view, multiply(translate(...offset), multiply(rotation, scale(1, 4, 5)))));
      } else if(name === "canyon3" || name === "canyon4") {
        gl.uniformMatrix4fv(uModelView, false, multiply(view, multiply(translate(...offset), multiply(multiply(rotation, rotateY(0.2)), scale(1, 3, 2)))));
      } else if(name === "canyon5" || name === "canyon6") {
        gl.uniformMatrix4fv(uModelView, false, multiply(view, multiply(translate(...offset), multiply(multiply(rotation, multiply(rotateY(-0.3), rotateX(0.25))), scale(1, 1, 2)))));
      } else if(name === "canyon7" || name === "canyon8" || name === "canyon9" || name === "canyon10") {
        gl.uniformMatrix4fv(uModelView, false, multiply(view, multiply(translate(...offset), multiply(scale(0.5, 1, 3.5), multiply(rotation, rotateZ(0.75))))));
      } else if(name === "rock1") {
        gl.uniformMatrix4fv(uModelView, false, multiply(view, multiply(translate(...offset), multiply(rotation, scale(0.5, 0.5, 0.5)))));
      } else if(name === "rock2") {
        gl.uniformMatrix4fv(uModelView, false, multiply(view, multiply(translate(...offset), multiply(rotation, scale(0.5, 0.5, 0.5)))));
      } else if(name === "ground") {
        gl.uniformMatrix4fv(uModelView, false, multiply(view, multiply(translate(...offset), multiply(rotation, scale(5, 1, 5)))));
      } else if(name === "sun") {
        gl.uniformMatrix4fv(uModelView, false, multiply(view, multiply(translate(...lightWorld), multiply(rotation, scale(0.25, 0.25, 0.25)))));
        gl.uniform1i(uIsSun, 1);
      } else {
        gl.uniformMatrix4fv(uModelView, false, multiply(view, multiply(translate(...offset), rotation)));
      }
    }
    gl.uniform1i(uMapping, mapping);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }
  requestAnimationFrame(render);
}
requestAnimationFrame(render);
