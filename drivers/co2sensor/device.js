'use strict';

const BleBoxDevice = require('../../lib/bleboxdevice.js');

// co2Sensor: API type "multiSensor" with two sensors:
//   "co2"           - CO2 concentration in ppm         -> measure_co2
//   "co2Definition" - ventilation level 0..6 (7-level   -> co2_level
//                     scale from the manual; same encoding as the BleBox
//                     Home Assistant integration)
// Level order matters: the co2_level_at_least condition compares indexes.
const CO2_LEVELS = ['excellent', 'good', 'acceptable', 'moderate', 'poor', 'insufficient', 'critical'];

class co2SensorDevice extends BleBoxDevice {

  async pollBleBox() {
    const result = await this.bbApi.multiSensorGetState(this.getSetting('address'), this.getSetting('apiLevel'));

    for (const sensor of result.multiSensor.sensors) {
      if (sensor.value === null || sensor.value === undefined) continue;

      if (sensor.type === 'co2') {
        if (sensor.value !== this.getCapabilityValue('measure_co2')) {
          await this.setCapabilityValue('measure_co2', sensor.value).catch((err) => this.log(err));
        }
      }

      if (sensor.type === 'co2Definition') {
        const level = CO2_LEVELS[sensor.value];
        if (!level) {
          this.log(`Unknown co2Definition value: ${sensor.value}`);
          continue;
        }
        // co2_level_changed (driver.flow.compose.json) is fired by Homey itself
        // on setCapabilityValue of this custom capability.
        if (level !== this.getCapabilityValue('co2_level')) {
          await this.setCapabilityValue('co2_level', level).catch((err) => this.log(err));
        }
      }
    }
  }

  isCo2LevelAtLeast(level) {
    const current = CO2_LEVELS.indexOf(this.getCapabilityValue('co2_level'));
    return current >= 0 && current >= CO2_LEVELS.indexOf(level);
  }

}

module.exports = co2SensorDevice;
