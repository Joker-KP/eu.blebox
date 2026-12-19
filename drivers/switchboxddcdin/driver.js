'use strict';

const switchBoxDDINDriver = require('../switchboxddin/driver');

// switchBoxD DC DIN: same API as switchBoxD DIN (two relays, two inputs),
// powered from 12-24V DC. Separate driver for its own product name and images.
class switchBoxDDCDINDriver extends switchBoxDDINDriver {

  onSwitchBoxInit() {
    this.driverName = 'switchBoxDDCDINDriver';
    this.driverProduct = ['switchBoxD_DC_DIN'];
  }

  getRelayFlowCards() {
    return [
      { prefix: 'onoff.relaydcdin1', index: 0 },
      { prefix: 'onoff.relaydcdin2', index: 1 },
    ];
  }

}

module.exports = switchBoxDDCDINDriver;
