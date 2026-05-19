export const FIXED_POINT_PRECISION = 1000;
export const FIXED_POINT_SHIFT = 10;
export const FIXED_POINT_MASK = 0x3FF;

export class Fixed64 {
  private _raw: number;

  private constructor(rawValue: number) {
    this._raw = Math.floor(rawValue);
  }

  static fromRaw(raw: number): Fixed64 {
    return new Fixed64(raw);
  }

  static fromNumber(value: number): Fixed64 {
    return new Fixed64(Math.floor(value * FIXED_POINT_PRECISION));
  }

  static fromString(value: string): Fixed64 {
    const num = parseFloat(value);
    return Fixed64.fromNumber(num);
  }

  static zero(): Fixed64 {
    return new Fixed64(0);
  }

  static one(): Fixed64 {
    return new Fixed64(FIXED_POINT_PRECISION);
  }

  get raw(): number {
    return this._raw;
  }

  toNumber(): number {
    return this._raw / FIXED_POINT_PRECISION;
  }

  toString(): string {
    return this.toNumber().toString();
  }

  add(other: Fixed64): Fixed64 {
    return new Fixed64(this._raw + other._raw);
  }

  sub(other: Fixed64): Fixed64 {
    return new Fixed64(this._raw - other._raw);
  }

  mul(other: Fixed64): Fixed64 {
    const product = Math.floor((this._raw * other._raw) / FIXED_POINT_PRECISION);
    return new Fixed64(product);
  }

  div(other: Fixed64): Fixed64 {
    if (other._raw === 0) {
      throw new Error('Division by zero');
    }
    const quotient = Math.floor((this._raw * FIXED_POINT_PRECISION) / other._raw);
    return new Fixed64(quotient);
  }

  mulInt(other: number): Fixed64 {
    return new Fixed64(this._raw * Math.floor(other));
  }

  divInt(other: number): Fixed64 {
    if (other === 0) {
      throw new Error('Division by zero');
    }
    return new Fixed64(Math.floor(this._raw / other));
  }

  neg(): Fixed64 {
    return new Fixed64(-this._raw);
  }

  abs(): Fixed64 {
    return new Fixed64(Math.abs(this._raw));
  }

  sign(): number {
    return this._raw > 0 ? 1 : this._raw < 0 ? -1 : 0;
  }

  eq(other: Fixed64): boolean {
    return this._raw === other._raw;
  }

  neq(other: Fixed64): boolean {
    return this._raw !== other._raw;
  }

  lt(other: Fixed64): boolean {
    return this._raw < other._raw;
  }

  lte(other: Fixed64): boolean {
    return this._raw <= other._raw;
  }

  gt(other: Fixed64): boolean {
    return this._raw > other._raw;
  }

  gte(other: Fixed64): boolean {
    return this._raw >= other._raw;
  }

  min(other: Fixed64): Fixed64 {
    return this._raw < other._raw ? this : other;
  }

  max(other: Fixed64): Fixed64 {
    return this._raw > other._raw ? this : other;
  }

  clamp(min: Fixed64, max: Fixed64): Fixed64 {
    if (this._raw < min._raw) return min;
    if (this._raw > max._raw) return max;
    return this;
  }

  floor(): Fixed64 {
    return new Fixed64(Math.floor(this._raw / FIXED_POINT_PRECISION) * FIXED_POINT_PRECISION);
  }

  ceil(): Fixed64 {
    return new Fixed64(Math.ceil(this._raw / FIXED_POINT_PRECISION) * FIXED_POINT_PRECISION);
  }

  round(): Fixed64 {
    const integerPart = Math.floor(this._raw / FIXED_POINT_PRECISION);
    const fractionalPart = this._raw % FIXED_POINT_PRECISION;
    if (fractionalPart >= FIXED_POINT_PRECISION / 2) {
      return new Fixed64((integerPart + 1) * FIXED_POINT_PRECISION);
    }
    return new Fixed64(integerPart * FIXED_POINT_PRECISION);
  }

  sqrt(): Fixed64 {
    if (this._raw < 0) {
      throw new Error('Cannot compute sqrt of negative number');
    }
    const result = Math.floor(Math.sqrt(this._raw * FIXED_POINT_PRECISION));
    return new Fixed64(result);
  }

  static sum(values: Fixed64[]): Fixed64 {
    let total = 0;
    for (const v of values) {
      total += v._raw;
    }
    return new Fixed64(total);
  }

  static lerp(a: Fixed64, b: Fixed64, t: Fixed64): Fixed64 {
    const diff = b.sub(a);
    return a.add(diff.mul(t));
  }
}

export const F = (value: number): Fixed64 => Fixed64.fromNumber(value);
export const F_RAW = (raw: number): Fixed64 => Fixed64.fromRaw(raw);
export const F_ZERO = Fixed64.zero();
export const F_ONE = Fixed64.one();
