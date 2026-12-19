'use strict';

const BleBoxDriver_v2 = require('../../lib/bleboxdriver_v2.js');

class energyMeterDINDriver extends BleBoxDriver_v2 {

  onInitAddOn() {
    this.driverName = 'energyMeterDINDriver';
    this.driverType = 'multiSensor';
    this.driverProduct = ['smartEnergyMeter'];
    this.drivermDNSSDMethod = true;
    this.driverIPAddressMethod = true;
    this.driverActions = false;
    this.driverPolling = true;
    this.driverPollingInterval = 2000;
  }

}

module.exports = energyMeterDINDriver;
