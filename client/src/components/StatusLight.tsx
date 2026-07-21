import type { DeviceState } from '../machine/deviceState';

const STATE_LABELS: Record<DeviceState, string> = {
  idle: '待命',
  listening: '聆听中',
  thinking: '思考中',
  responding: '回应中',
  error: '出错了',
};

export interface StatusLightProps {
  state: DeviceState;
}

/**
 * Device status light (Task 7 / AC-1).
 * Light effects per state (see device.css):
 *   idle warm-white breathe / listening teal pulse / thinking amber fast
 *   breathe / responding soft-blue flow / error red slow blink.
 */
export default function StatusLight({ state }: StatusLightProps) {
  return (
    <div
      className="status-light"
      data-state={state}
      role="status"
      aria-label={`设备状态：${STATE_LABELS[state]}`}
    >
      <span className="status-light-core" />
    </div>
  );
}
