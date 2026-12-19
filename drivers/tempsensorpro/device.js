'use strict';

const BleBoxDevice = require('../../lib/bleboxdevice.js');

class tempSensorProDevice extends BleBoxDevice {

  async pollBleBox()
	{
    await this.bbApi.multiSensorGetState(this.getSetting('address'), this.getSetting('apiLevel'))
    .then(async result => {
      for (const element of result.multiSensor.sensors) {
        if (element.type !== 'temperature') continue;
        if (element.id < 0 || element.id > 3) continue;
        const sensorNo = element.id + 1;
        const capName = `measure_temperature.sensor${sensorNo}`;
        if (!this.hasCapability(capName)) {
          try {
            await this.addCapability(capName);
          } catch (e) {
            this.log('addCapability failed:', capName, e.message);
            continue;
          }
        }

        const newValue = element.value / 100;
        const oldValue = this.getCapabilityValue(capName);

        await this.setCapabilityValue(capName, newValue)
        .catch(err => {
          this.log(err);
        });

        // Fire the device trigger only on an actual change (skip the initial
        // null -> value transition so flows don't fire on startup/repair).
        if (typeof oldValue === 'number' && oldValue !== newValue) {
          this.homey.flow.getDeviceTriggerCard(`measure_temperature.sensor${sensorNo}_changed`)
            .trigger(this, { [capName]: newValue })
            .catch(err => {
              this.log(err);
            });
        }
      }
    })
    .catch(error => {
      this.log(error);
    })
	}
}

module.exports = tempSensorProDevice;
