// Samuel Landis | November 30 2026
// Loaded after the fluid library, it only changes the library's settings and adds clearFluid()

config.SUNRAYS = false;          // not needed
config.DYE_RESOLUTION = 512;     // lower quality so the scene and the fluid both run smoothly
config.SIM_RESOLUTION = 96;
config.SPLAT_RADIUS = 0.1;
config.DENSITY_DISSIPATION = 1.2; // glow fades away quickly
config.VELOCITY_DISSIPATION = 0.4;
initFramebuffers();               // rebuild the library's textures with the new settings

// Empty the fluid (used when a level starts); the library has no function for this
function clearFluid() {
  gl.disable(gl.BLEND);
  colorProgram.bind();
  gl.uniform4f(colorProgram.uniforms.color, 0, 0, 0, 1);
  for (const target of [dye.read, dye.write, velocity.read, velocity.write]) blit(target);
}
