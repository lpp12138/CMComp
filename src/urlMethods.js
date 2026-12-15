// Some WebViews have the URL constructor without the newer static helpers.
export function urlMethods(Base) {
  if (Base.parse && Base.canParse) return Base;
  return class extends Base {
    static parse(input, base) {
      try {
        return new Base(input, base);
      } catch {
        return null;
      }
    }
    static canParse(input, base) {
      return !!this.parse(input, base);
    }
  };
}
