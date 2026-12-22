export async function call(name, ...args) {
  const { value, error } = await window.studio[name](...args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return value;
}
