import type { ReactNode } from 'react';
import './device.css';

export interface DeviceShellProps {
  statusLight: ReactNode;
  screen: ReactNode;
  talkButton: ReactNode;
  /** Rendered under the device body (e.g. TextInputFallback). */
  footer?: ReactNode;
}

/**
 * Skeuomorphic device shell (Task 7 / AC-1): rounded "body" panel holding
 * the status light, screen cutout and the big talk button, centered in a
 * dark room background.
 */
export default function DeviceShell({
  statusLight,
  screen,
  talkButton,
  footer,
}: DeviceShellProps) {
  return (
    <div className="device-room">
      <div className="device-body">
        <div className="device-top">{statusLight}</div>
        {screen}
        <div className="device-bottom">{talkButton}</div>
      </div>
      {footer && <div className="device-footer">{footer}</div>}
    </div>
  );
}
