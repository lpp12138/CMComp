import { imageTool } from './mcpImage.js'
import { profileTool } from './mcpProfile.js'
import { savedTool } from './mcpSaved.js'
import { postTool } from './mcpPost.js'
import { tools as shared } from './tools.js'
import { groupMenuTool } from './mcpMenus.js'
export { discoveryPolicy, valid } from './tools.js'

function readTool(name, description, properties, required, openWorldHint) {
  return {
    name, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint },
  }
}

const word = { type: 'string', minLength: 1, maxLength: 80 }
const discovery = readTool('discover_circles',
  '推荐新社团、找本子或核对题材，按公开关键词查本届 Circle.ms 和网页。query 传单个原文题材或作品名，names 可附网页找到的社团原名。按证据筛选，目录匹配不证明有新刊。不要传私人资料。', {
    query: word,
    names: { type: 'array', items: word, minItems: 1, maxItems: 3, description: '追加逐一核对的公开社团名或作者名' },
    day: { type: 'integer', minimum: 1, maximum: 3 },
    marked: { type: 'boolean', description: '限定官网收藏状态，false 只看未收藏' },
    exclude: { type: 'array', items: word, maxItems: 30, description: '本地排除的社团名、作者名或网页 ID，不发送给搜索服务' },
    limit: { type: 'integer', minimum: 1, maximum: 10, default: 5 },
    offset: { type: 'integer', minimum: 0, default: 0, description: '本轮各词首屏合并后的偏移，每次调用重新查询' },
    profileLimit: { type: 'integer', minimum: 0, maximum: 3, default: 0, description: '额外读取最多几个匹配社团的公开详情，补核题材和品书线索。优先查 names，可能较慢' },
    requireTopic: { type: "boolean", description: "只保留目录名称、作者、分类或简介中明确含 query 的结果" },
    catalogOnly: { type: 'boolean', description: '仅查实时目录，跳过网页搜索' },
  }, ['query'], true)

// Some clients deny all tools that can mutate state, even with apply=false.
// Make read-only calls enforceable at both ends, independently of client UI.
function preview(name, base, description, required = []) {
  const { apply, ...properties } = shared.find(t => t.name === base).inputSchema.properties
  if (properties.ids) properties.ids = { ...properties.ids, maxItems: 10 }
  return readTool(name, description, properties, required, true)
}

export const tools = [
  preview('preview_menus', 'scan_menus', '只读查找指定摊位的新品书。用 search_circles 返回的本地 ids，每次最多 10 个。查全部或一组收藏优先用 find_group_menus。state=confident 可直接报告，finding=post 为作者原帖，image 为视觉证据。未完成或未找到不能证明未发布。', ['ids']),
  preview('search_catalog', 'web_catalog', 'web_catalog 的只读查询。查本轮 Circle.ms 目录一屏，社团原名或作者单独传 query，省略 query 和 day 读取当前屏。webId 仅用于 get_catalog_profile。'),
  readTool('get_context', '查看当前工作区类型、届次和日期、可用能力、写权限与星标分布。无需传入密钥。', {
    includePreferences: {type:'boolean', description:'仅当用户要求按个人偏好推荐或查看偏好时，读取偏好关键词和排除词。不得直接转交外部搜索。'}
  }, [], false),
  groupMenuTool, discovery, postTool, imageTool, profileTool, savedTool,
  ...shared.map(tool => tool.name !== 'list_items' ? tool :
    readTool('list_items', '查看购买清单，可限定 boothId。大清单传 limit 或 offset，返回 total、results、nextOffset，继续传 offset=nextOffset。两者都省略时兼容旧版，返回数组。', {
      ...tool.inputSchema.properties,
      limit: {type:'integer', minimum:1, maximum:100, description:'每页最多返回的需求数。分页默认 30'},
      offset: {type:'integer', minimum:0, description:'筛选后跳过的需求数'},
    }, [], false)
  ),
]
