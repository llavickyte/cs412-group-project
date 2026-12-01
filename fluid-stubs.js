// Samuel Landis | November 30 2026
// The fluid library was written for its own demo page, so it looks for things this game does not have
// These stand-ins let us use the library file unmodified
function ga() {}   // the library reports analytics through a function called ga

// the library builds a settings menu with dat.GUI, this stand-in accepts every call and does nothing
const noop = new Proxy(function () {}, {
  get: (target, key) => (key === "__li" ? { style: {} } : key === "domElement" ? { parentElement: document.body } : noop),
  apply: () => noop
});
const dat = { GUI: function () { return noop; } };
