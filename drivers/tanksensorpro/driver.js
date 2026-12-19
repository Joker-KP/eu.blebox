'use strict';

const BleBoxDriver_v2 = require('../../lib/bleboxdriver_v2.js');

class tankSensorPRODriver extends BleBoxDriver_v2 {

  onInitAddOn() {
    this.driverName = 'tankSensorPRODriver';
    this.driverType = 'multiSensor';
    this.driverProduct = ['tankSensor_PRO'];
    this.drivermDNSSDMethod = true;
    this.driverIPAddressMethod = true;
    this.driverActions = false;
    this.driverPolling = true;
    this.driverPollingInterval = 5000;
  }

}

module.exports = tankSensorPRODriver;
