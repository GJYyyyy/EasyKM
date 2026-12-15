// 视口自适应布局中读取 DOM 高度的辅助函数。

export function cssNumber(value) {
  const number = Number.parseFloat(value)
  return Number.isFinite(number) ? number : 0
}

export function outerHeight(element) {
  if (!element) return 0
  const style = getComputedStyle(element)
  return element.getBoundingClientRect().height
    + cssNumber(style.marginTop)
    + cssNumber(style.marginBottom)
}

export function verticalBoxSize(element) {
  if (!element) return 0
  const style = getComputedStyle(element)
  return cssNumber(style.paddingTop)
    + cssNumber(style.paddingBottom)
    + cssNumber(style.borderTopWidth)
    + cssNumber(style.borderBottomWidth)
}
