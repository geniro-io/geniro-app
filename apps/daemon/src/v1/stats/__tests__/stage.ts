export const stage = (id: string, responsible: string[]) => ({
  id,
  title: id,
  goal: `${id} done`,
  responsible,
});
