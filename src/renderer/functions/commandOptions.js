import { h } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import { COMMAND_GROUPS } from './commandCatalog'
import { commandGroupIconName, commandIconName } from './iconCatalog'

export function iconLabel(iconName, text) {
  return h(
    'span',
    { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
    [h(AppIcon, { name: iconName, size: 14 }), text]
  )
}

export function buildCommandCascaderOptions() {
  return COMMAND_GROUPS.map((group) => ({
    value: group.key,
    label: iconLabel(commandGroupIconName(group.key), group.label),
    title: group.label,
    children: group.commands.map((command) => ({
      value: command.type,
      label: iconLabel(commandIconName(command.type), command.label),
      title: command.label,
    })),
  }))
}
