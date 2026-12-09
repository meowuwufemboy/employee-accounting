export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function notFound(_request, _response, next) {
  next(new HttpError(404, 'Маршрут не найден.'));
}

export function handleError(error, _request, response, next) {
  if (response.headersSent) return next(error);

  if (error instanceof HttpError) {
    return response.status(error.status).json({ error: error.message });
  }
  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ error: 'Тело запроса должно содержать корректный JSON.' });
  }
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ error: 'Тело запроса слишком большое.' });
  }
  if (error.type === 'charset.unsupported' || error.type === 'encoding.unsupported') {
    return response.status(415).json({ error: 'Кодировка тела запроса не поддерживается.' });
  }
  if (error.type === 'request.aborted' || error.type === 'request.size.invalid') {
    return response.status(400).json({ error: 'Не удалось прочитать тело запроса целиком.' });
  }
  if (error instanceof URIError && error.status === 400) {
    return response.status(400).json({ error: 'Некорректный адрес запроса.' });
  }
  if (error.code === 'P2002') {
    return response.status(409).json({ error: 'Такая почта или привязка аккаунта уже используется.' });
  }
  if (error.code === 'P2003') {
    return response.status(409).json({ error: 'Операция конфликтует со связанными записями.' });
  }
  if (error.code === 'P2025') {
    return response.status(404).json({ error: 'Запись не найдена.' });
  }
  if (error.code === 'P2034') {
    return response.status(409).json({ error: 'Данные изменились во время запроса. Повторите действие.' });
  }

  console.error('Ошибка обработки запроса', error.name, error.code ?? '');
  return response.status(500).json({ error: 'Внутренняя ошибка сервера.' });
}
