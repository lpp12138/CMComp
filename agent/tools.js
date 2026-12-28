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
const tool = (name, description, properties, required = [], readOnlyHint = false, constraints = {}) => ({
  name,
  description,
  inputSchema: { ...schema(properties, required), ...constraints },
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

export const discoveryGuard = '发现新社团、找新刊和核对参展只用公开网页与本轮实时目录。禁止用浏览缓存、历史卡片或个人库凑推荐。'
export const discoveryPolicy = discoveryGuard + '仅查自己的品书库、队伍清单或操作已有摊位时才用 search_circles 或 recommend_circles。'

const localFilters = {
  query: { ...query, description: '关键词以空格分隔且全部命中，也可输入完整摊位号。可匹配备注和购买需求。' },
  aliases: { type: 'array', maxItems: 8, items: { type: 'string', minLength: 1, maxLength: 100 }, description: 'query 的完整替代查询，如作品日文名。任一命中即可，原查询优先。' },
  exclude: { type: 'string', maxLength: 500, description: '本轮排除词，逗号分隔，任一命中即排除' },
  day: { type: 'integer', minimum: 1, maximum: 3 },
  hall: { type: 'string', minLength: 1, description: '展馆，如东、东7、西3·4' },
  genre: { type: 'string', minLength: 1, description: '精确题材原名，模糊匹配用 query' },
  marked,
  color,
  priority: { type: 'integer', minimum: 0, maximum: 1, description: '1 优先前往，0 非优先' },
  progress: { type: 'string', enum: ['pending', 'queued', 'bought', 'other'] },
  hasMenu: { type: 'boolean', description: '已有品书链接或图片' },
  hasImage: { type: 'boolean', description: '已有品书图片，false 可查缺图' },
  limit,
  offset,
}

export const tools = [
  tool('web_search', '使用当前接口搜索公开网页，返回最多 6 条标题、链接和摘要。只用公开社团名、作者、活动或题材关键词，不传个人备注或清单。', { query: { type: 'string', minLength: 1, maxLength: 100 } }, ['query'], true),
  tool(
    'web_catalog',
    '查 Circle.ms 当届目录一屏，优先用社团原名或作者逐个核对。省略 query 和 day 读取当前屏。仅证明目录信息，不能据此断言有新刊或品书。webId 不能用作本地 ID。默认预览，用户明确要求合入个人库时才传 apply=true。',
    {
      query: { type: 'string', description: '公开关键词，不传个人备注' },
      day: { type: 'integer', minimum: 1, maximum: 3 },
      marked: { type: 'boolean', description: '限定官网收藏状态，false 仅未收藏，指定后排除状态未知的社团' },
      exclude: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 80 }, maxItems: 30, description: '本地按社团名、作者原名或 webId 完整匹配排除，去重后再取 limit，不发送给官网' },
      limit: { type: 'integer', minimum: 1, maximum: 60, description: '筛选后本屏返回及合入的社团上限，省略返回本屏所有匹配项' },
      apply: { type: 'boolean', default: false },
    },
  ),
  tool(
    'search_circles',
    '仅查询用户自己的品书库或队伍清单，不用于发现新社团或核对参展。按 nextOffset 续查，match.fields 标明关键词来源，备注和需求不能证明出品。',
    { ...localFilters, preferred: { type: 'boolean', description: '使用偏好排序和隐藏词' } },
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
    '直接收藏到 Circle.ms 并更新颜色或备注。除 id 外，至少传 color 或 circleNote 之一。仅收藏用 set_mark。',
    {
      id,
      color,
      circleNote: { type: 'string', description: '省略保留原备注，仅在明确要求清空时传空字符串' },
    },
    ['id'],
    false,
    { minProperties: 2 },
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
  tool('scan_menus', '按本地摊位 ID 查找品书候选，省略 ids 扫描全部星标。建议小批预览。预览 confident 表示已命中，分帖按社团合并。自动补齐仍需唯一高置信候选。review 需核对原帖，empty 为未找到，incomplete 为未完成。仅用户明确要求更新时设 apply=true，自动补齐星标品书并保留已有图片。', {
    ids: { type: 'array', minItems: 1, items: id, description: '来自 search_circles 的本地 ID，去重后按传入顺序返回' },
    mode: {
      type: 'string', enum: ['auto', 'reader', 'name', 'explore', 'tools'], default: 'auto',
      description: 'auto 自动，reader 读取社交主页。以下仅预览，可能计费。name 按社团名联网查找。explore 用 X Search 深查单个 ID。tools 在配置模型的原生客户端读取登录态时间线并将公开帖子和图片交给模型核对，仅一个 ID。',
    },
    apply: { type: 'boolean', default: false },
  }),
  tool(
    'recommend_circles',
    '仅在用户自己的品书库或队伍清单中按偏好及关键词筛选，不用于发现新社团或核对参展。按 nextOffset 续查。reasons 为空表示无偏好依据，严格推荐传 matchedOnly=true，允许零结果。',
    { ...localFilters, matchedOnly: { type: 'boolean', description: '仅保留有偏好理由的结果，单独已星标不算偏好依据' } },
    [],
    true,
  ),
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
        (schema.minProperties == null || Object.keys(input).length >= schema.minProperties) &&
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
        input.length <= (schema.maxItems ?? Infinity) &&
        input.every((item) => valid(item, schema.items))
      )
    case 'integer':
      return Number.isInteger(input) && input >= schema.minimum && input <= (schema.maximum ?? Infinity)
    case 'string':
      return (
        typeof input === 'string' &&
        (schema.maxLength == null || Array.from(input).length <= schema.maxLength) &&
        (schema.pattern == null || new RegExp(schema.pattern).test(input)) &&
        (!schema.enum || schema.enum.includes(input)) &&
        input.trim().length >= (schema.minLength ?? 0) &&
        (schema.format !== 'uri' || /^https?:$/.test(URL.parse(input)?.protocol))
      )
    case 'boolean':
      return typeof input === 'boolean'
  }
}
