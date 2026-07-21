import type { ReactNode } from 'react';
import type { DeviceState } from '../machine/deviceState';
import './device.css';

export interface DeviceShellProps {
  statusLight: ReactNode;
  screen: ReactNode;
  talkButton: ReactNode;
  /** Rendered under the device body (e.g. TextInputFallback). */
  footer?: ReactNode;
  /** Drives the ambient room glow (T12); omitting keeps the neutral room. */
  state?: DeviceState;
}

/**
 * Skeuomorphic device shell (Task 7 / AC-1): rounded "body" panel holding
 * the status light, screen cutout and the big talk button, centered in a
 * dark room background. The room's ambient glow follows the device state
 * so the whole page "breathes" with the status light (T12).
 */
export default function DeviceShell({
  statusLight,
  screen,
  talkButton,
  footer,
  state,
}: DeviceShellProps) {
  return (
    <div className="device-room" data-state={state ?? 'idle'}>
      <div className="device-ambient" aria-hidden="true" />
      <div className="device-body">
        <div className="device-top">{statusLight}</div>
        {screen}
        <div className="device-bottom">{talkButton}</div>
        <div className="device-grille" aria-hidden="true" />
      </div>
      {footer && <div className="device-footer">{footer}</div>}
    </div>
  );
}
