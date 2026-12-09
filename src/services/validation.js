import { HttpError } from '../middleware/errors.js';

export function readBody(body, required, optional = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Отправьте JSON-объект.');
  }

  const allowed = { ...required, ...optional };
  const unknown = Object.keys(body).find(field => !Object.hasOwn(allowed, field));
  if (unknown !== undefined) {
    throw new HttpError(400, unknown ? `Неизвестное поле «${unknown}».` : 'Имя поля не может быть пустым.');
  }

  const parsed = {};
  for (const [field, validate] of Object.entries(allowed)) {
    if (Object.hasOwn(required, field) || Object.hasOwn(body, field)) {
      parsed[field] = validate(body[field]);
    }
  }
  return parsed;
}

export function textField(label, max) {
  return value => {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed || trimmed.length > max) {
      throw new HttpError(400, `Поле «${label}» должно содержать от 1 до ${max} символов.`);
    }
    if (trimmed.includes('\0')) {
      throw new HttpError(400, `Поле «${label}» содержит недопустимый нулевой символ.`);
    }
    return trimmed;
  };
}

export function optionalText(label, max) {
  const validate = textField(label, max);
  return value => {
    if (value === null || (typeof value === 'string' && !value.trim())) return null;
    return validate(value);
  };
}

export function email(value) {
  const normalized = textField('Почта', 254)(value).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new HttpError(400, 'Укажите действительный адрес электронной почты.');
  }
  return normalized;
}

export function recordId(value) {
  let number = value;
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 2147483647) {
    throw new HttpError(400, 'Идентификатор должен быть положительным целым числом.');
  }
  return number;
}

export function departmentId(value) {
  if (typeof value !== 'number') throw new HttpError(400, 'Укажите числовой идентификатор отдела.');
  return recordId(value);
}

export function dateField(label) {
  return value => {
    if (typeof value === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) {
      const date = new Date(`${value}T00:00:00.000Z`);
      if (!Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value) return date;
    }
    throw new HttpError(400, `Укажите действительную дату «${label}» в формате ГГГГ-ММ-ДД.`);
  };
}
