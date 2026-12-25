/** 다시 그려진 뒤 초점을 옮긴다. 초점이 있던 요소가 사라지는 동작에 쓴다. */
export const focusSoon = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus())
