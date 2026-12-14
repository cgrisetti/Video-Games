class_name M0InteractTrigger
extends Area3D

## Gamepad + KB+M friendly in-world M0 test trigger (Y / E Interact or auto-enter for Hearth Pad).

enum TriggerKind {
	SURGE_CAIRN = 0,
	HAZARD_POST = 1,
	HEARTH_PAD = 2,
}

@export var trigger_kind: TriggerKind = TriggerKind.SURGE_CAIRN
@export var prompt_label: String = "Interact [Y / E]"
@export var auto_trigger_on_enter: bool = false
