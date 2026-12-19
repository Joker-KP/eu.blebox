'use strict';

const BleBoxDevice = require('../../lib/bleboxdevice.js');

// openSensor: API type "multiSensor", a single sensor of type "openStatus".
// Value encoding (same as BleBox Home Assistant integration):
//   0 open, 1 unclosed or unlocked, 2 ajar (tilted), 3 closed but unlocked, 4 closed
// 2-state detection mode reports 0/4, 3-state mode additionally 2.
const OPEN_STATUS = {
  0: 'open',
  1: 'unclosed_or_unlocked',
  2: 'tilted',
  3: 'closed_but_unlocked',
  4: 'closed',
};
const CLOSED_STATES = ['closed', 'closed_but_unlocked'];

class openSensorDevice extends BleBoxDevice {

  async pollBleBox() {
    const result = await this.bbApi.multiSensorGetState(this.getSetting('address'), this.getSetting('apiLevel'));
    const sensor = result.multiSensor.sensors.find((s) => s.type === 'openStatus');
    if (!sensor || sensor.value === null || sensor.value === undefined) return;

    const status = OPEN_STATUS[sensor.value];
    if (!status) {
      this.log(`Unknown openStatus value: ${sensor.value}`);
      return;
    }

    // open_status_changed (defined in the capability's $flow) is fired by
    // Homey itself on setCapabilityValue; alarm_contact is a system capability
    // with its own auto-generated cards.
    if (status !== this.getCapabilityValue('open_status')) {
      await this.setCapabilityValue('open_status', status).catch((err) => this.log(err));
    }

    const open = !CLOSED_STATES.includes(status);
    if (open !== this.getCapabilityValue('alarm_contact')) {
      await this.setCapabilityValue('alarm_contact', open).catch((err) => this.log(err));
    }
  }

}

module.exports = openSensorDevice;
