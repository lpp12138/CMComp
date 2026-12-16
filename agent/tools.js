// Shared by the buyer UI and the stdio adapter.
const id = { type: 'string', minLength: 1, description: 'CMComp 摊位 ID，由搜索返回' }
const query = { type: 'string', description: '社团名、作者、摊位号或关键词' }
const limit = { type: 'integer', minimum: 1, maximum: 100, default: 30 }
const offset = { type: 'integer', minimum: 0, default: 0, description: '从结果开头跳过的摊位数' }
const marked = { type: 'boolean', description: '是否已标星' }
const color = { type: 'integer', minimum: 1, maximum: 18, description: '收藏颜色编号' }
const schema = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const tool = (name, description, properties, required = [], readOnlyHint = false) => ({
  name,
  description,
  inputSchema: schema(properties, required),
  annotations: { readOnlyHint },
})
const item = schema(
  {
    name: { type: 'string', minLength: 1 },
    quantity: { type: 'integer', minimum: 1, maximum: 9999 },
    price: { type: 'integer', minimum: 0, maximum: 1e9, description: '日元单价' },
  },
  ['name', 'quantity', 'price'],
)

export const tools = [
  tool('web_search', '使用当前接口搜索公开网页，返回最多 6 条标题、链接和摘要。只用公开社团名、作者、活动或题材关键词，不传个人备注或清单。', { query: { type: 'string', minLength: 1, maxLength: 100 } }, ['query'], true),
  tool(
    'web_catalog',
    '搜索 Circle.ms 官网目录，可用 query 和 day 限定关键词和日期。两项都省略时读取当前列表。默认预览，apply 为 true 时将本屏社团和社团图合入个人库。',
    {
      query,
      day: { type: 'integer', minimum: 1, maximum: 3 },
      apply: { type: 'boolean', default: false },
    },
  ),
  tool(
    'search_circles',
    '搜索当前清单中的摊位，可按天、标星、颜色、品书和偏好筛选。',
    {
      query,
      day: { type: 'integer', minimum: 1, maximum: 3 },
      limit,
      offset,
      marked,
      color,
      hasMenu: { type: 'boolean' },
      preferred: { type: 'boolean' },
    },
    [],
    true,
  ),
  tool('get_circle', '查看指定摊位的详细资料。', { id }, ['id'], true),
  tool('list_items', '列出购买需求，可限定一个摊位。', { boothId: id }, [], true),
  tool('locate_circle', '让客户端在地图上定位指定摊位。', { id }, ['id']),
  tool('set_progress', '修改整个摊位的购买进度。pending 未购买、queued 在排、bought 已购买、other 其他（需要 progressNote 备注）。', { id, progress: { type: 'string', enum: ['pending', 'queued', 'bought', 'other'] }, progressNote: { type: 'string' } }, ['id', 'progress']),
  tool('set_mark', '设置或取消摊位星标。个人库中已关联的社团会直接修改 Circle.ms 收藏，取消范围沿用官网设置。', { id, marked }, ['id', 'marked']),
  tool(
    'edit_favorite',
    '直接收藏到 Circle.ms 并更新颜色或备注，至少填写一项。',
    {
      id,
      color,
      circleNote: { type: 'string' },
    },
    ['id'],
  ),
  tool(
    'add_items',
    '向同一摊位一次添加多种物品，提交后会新增购买记录。',
    {
      boothId: id,
      rows: { type: 'array', minItems: 1, items: item },
    },
    ['boothId', 'rows'],
  ),
  tool(
    'update_menu',
    '保存已核实的品书原帖和可选图片，或单独补充社交主页。图片必须附带原帖。',
    {
      id,
      socialUrl: { type: 'string', format: 'uri' },
      menuUrl: { type: 'string', format: 'uri' },
      imageUrl: { type: 'string', format: 'uri' },
    },
    ['id'],
  ),
  tool('scan_menus', '查找品书候选。默认仅预览，用户要求写入时才启用 apply。', {
    ids: { type: 'array', items: id },
    apply: { type: 'boolean', default: false },
  }),
  tool('recommend_circles', '依照已设置的偏好及关键词推荐摊位。', { query, limit, offset }, [], true),
]

// Validate the small set of JSON Schema types used by our tool definitions.
// In particular, a string such as "false" must never turn on apply.
export function valid(input, schema) {
  switch (schema.type) {
    case 'object':
      return (
        input !== null &&
        typeof input === 'object' &&
        !Array.isArray(input) &&
        schema.required.every((k) => Object.hasOwn(input, k)) &&
        Object.entries(input).every(
          ([key, value]) =>
            Object.hasOwn(schema.properties, key) && valid(value, schema.properties[key]),
        )
      )
    case 'array':
      return (
        Array.isArray(input) &&
        input.length >= (schema.minItems ?? 0) &&
        input.every((item) => valid(item, schema.items))
      )
    case 'integer':
      return Number.isInteger(input) && input >= schema.minimum && input <= (schema.maximum ?? Infinity)
    case 'string':
      return (
        typeof input === 'string' &&
        (schema.maxLength == null || Array.from(input).length <= schema.maxLength) &&
        (!schema.enum || schema.enum.includes(input)) &&
        input.trim().length >= (schema.minLength ?? 0) &&
        (schema.format !== 'uri' || /^https?:$/.test(URL.parse(input)?.protocol))
      )
    case 'boolean':
      return typeof input === 'boolean'
  }
}
