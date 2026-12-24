/** Compare search text across Turkish and English keyboards without changing displayed text. */
export const foldSearch = value => String(value ?? '').toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '');
