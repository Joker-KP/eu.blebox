'use strict';

const BleBoxDevice = require('../../lib/bleboxdevice.js');

// tankSensor PRO (API product "tankSensor_PRO"): API type "multiSensor",
// apiLevel 20230706. The probe pressure (sensor id 0, gaugePressure) is only
// an input; /state reports the derived values, each of which can be disabled
// in the wBox app and is then missing from /state:
//   liquidHeight (0.1 cm) -> measure_liquid_height (cm)
//   fillLevel    (0.1 %)  -> measure_fill_level    (%)
//   volume       (mL)     -> measure_volume        (L)
// Scales as in the BleBox blebox_uniapi library.
//
// Sensor "state" (blebox_uniapi BleboxSensorState): 0 idle, 1 initializing,
// 2 active, 3 error, 4 above range, 5 below range, 6 not configured.
// Only "active" readings are stored; otherwise the value is cleared and the
// device shows a warning.
//
// measure_<x>_changed triggers (driver.flow.compose.json) are fired by Homey
// itself on setCapabilityValue of these custom capabilities.
const SENSOR_MAP = {
  liquidHeight: ['measure_liquid_height', 10],
  fillLevel: ['measure_fill_level', 10],
  volume: ['measure_volume', 1000],
};
const STATE_ACTIVE = 2;
const STATE_WARNINGS = {
  0: 'Sensor idle',
  1: 'Sensor initializing',
  3: 'Measurement error - check the probe connection',
  4: 'Reading above the probe range',
  5: 'Reading below the probe range',
  6: 'Not configured - select the probe and set the tank height (and volume) in the wBox app',
};

class tankSensorPRODevice extends BleBoxDevice {

  async onBleBoxInit() {
    this._warning = null;
  }

  async pollBleBox() {
    const result = await this.bbApi.multiSensorGetState(this.getSetting('address'), this.getSetting('apiLevel'));
    const sensors = result.multiSensor.sensors.filter((s) => SENSOR_MAP[s.type]);

    await this._syncCapabilities(sensors);

    let warning = null;
    for (const sensor of sensors) {
      const [cap, divisor] = SENSOR_MAP[sensor.type];

      let value = null;
      if (sensor.state === STATE_ACTIVE && typeof sensor.value === 'number') {
        value = sensor.value / divisor;
      } else if (!warning) {
        warning = STATE_WARNINGS[sensor.state] || `Sensor state ${sensor.state}`;
      }

      if (value !== this.getCapabilityValue(cap)) {
        await this.setCapabilityValue(cap, value).catch((err) => this.log(err));
      }
    }

    await this._updateWarning(warning);
  }

  // Sensors disabled in the wBox app are missing from /state: keep the
  // capabilities in line with what the device reports.
  async _syncCapabilities(sensors) {
    const reported = new Set(sensors.map((s) => SENSOR_MAP[s.type][0]));
    for (const [cap] of Object.values(SENSOR_MAP)) {
      if (reported.has(cap) && !this.hasCapability(cap)) {
        await this.addCapability(cap).catch((err) => this.log(err));
      } else if (!reported.has(cap) && this.hasCapability(cap)) {
        await this.removeCapability(cap).catch((err) => this.log(err));
      }
    }
  }

  async _updateWarning(warning) {
    if (warning === this._warning) return;
    this._warning = warning;
    if (warning) {
      await this.setWarning(warning).catch((err) => this.log(err));
    } else {
      await this.unsetWarning().catch((err) => this.log(err));
    }
  }

  isGreaterThan(cap, value) {
    const current = this.getCapabilityValue(cap);
    return typeof current === 'number' && current > value;
  }

}

module.exports = tankSensorPRODevice;
