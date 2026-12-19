'use strict';

const BleBoxDevice = require('./bleboxdevice.js');

// Shared device class for the inputSensor family (inputSensorD: 2 inputs,
// inputSensorQ: 4 inputs). Both are API type "multiSensor" exposing one
// "binary" sensor per input (id 0..N-1, value 0/1).
//
// Each input maps to the sub-capability alarm_generic.inputN (N = id + 1).
// The number of inputs is defined by the capabilities listed in the driver's
// driver.compose.json, so subclasses need no code of their own.
//
// The user-defined input names from the wBox app (e.g. "Front door") come
// from /state/extended and are mirrored as capability titles.
//
// Homey auto-generates no flow cards for sub-capabilities, so this class
// fires the inputsensor_input_* trigger cards itself (registered in app.js).
const INPUT_CAP_REGEX = /^alarm_generic\.input(\d+)$/;

class BleBoxInputSensorDevice extends BleBoxDevice {

  async pollBleBox() {
    const result = await this.bbApi.multiSensorGetExtendedState(
      this.getSetting('address'),
      this.getSetting('apiLevel'),
    );

    for (const sensor of result.multiSensor.sensors) {
      if (sensor.type !== 'binary' || sensor.value === null || sensor.value === undefined) continue;

      const input = sensor.id + 1;
      const cap = `alarm_generic.input${input}`;
      if (!this.hasCapability(cap)) continue;

      await this._syncInputName(cap, input, sensor.name);

      const active = sensor.value !== 0;
      const prev = this.getCapabilityValue(cap);
      if (active === prev) continue;

      await this.setCapabilityValue(cap, active).catch((err) => this.log(err));
      // Skip the null -> value transition at startup to avoid spurious triggers.
      if (typeof prev === 'boolean') await this._fireInputTriggers(input, active);
    }
  }

  /**
   * List of inputs for the flow card autocomplete: [{ id: '1', name: 'Input 1' }, ...]
   */
  getInputList() {
    return this.getCapabilities()
      .map((cap) => cap.match(INPUT_CAP_REGEX))
      .filter((match) => match !== null)
      .map((match) => ({
        id: match[1],
        name: this._getInputTitle(match[0], match[1]),
      }))
      .sort((a, b) => Number(a.id) - Number(b.id));
  }

  isInputActive(input) {
    return this.getCapabilityValue(`alarm_generic.input${input}`) === true;
  }

  _getInputTitle(cap, input) {
    let options = {};
    try {
      options = this.getCapabilityOptions(cap) || {};
    } catch (err) {
      // No options set yet
    }
    return (options.title && options.title.en) || `Input ${input}`;
  }

  async _syncInputName(cap, input, name) {
    const title = (typeof name === 'string' && name.trim() !== '') ? name.trim() : `Input ${input}`;
    if (this._getInputTitle(cap, input) === title) return;
    await this.setCapabilityOptions(cap, { title: { en: title } })
      .catch((err) => this.log(err));
  }

  async _fireInputTriggers(input, active) {
    const tokens = {
      input_name: this._getInputTitle(`alarm_generic.input${input}`, input),
      active,
    };
    const state = { input: String(input) };
    const cardIds = [
      'inputsensor_input_changed',
      active ? 'inputsensor_input_activated' : 'inputsensor_input_deactivated',
    ];
    for (const cardId of cardIds) {
      await this.homey.flow.getDeviceTriggerCard(cardId)
        .trigger(this, tokens, state)
        .catch((err) => this.log(err));
    }
  }

}

module.exports = BleBoxInputSensorDevice;
