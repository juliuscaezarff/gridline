// The same ids select a road car in the garage, on the wire and in the simulation.
export const cars = [
  {
    id: 'i20',
    name: '2014–15 Hyundai Elite i20',
    paint: 'Red',
    color: '#c51e2d',
    model: '/models/trackday/i20.glb',
  },
  {
    id: 'vitara',
    name: 'Maruti Suzuki Grand Vitara',
    paint: 'Arctic White',
    color: '#f3f5f6',
    model: '/models/trackday/vitara.glb',
  },
  {
    id: 'xcent',
    name: 'Hyundai Xcent',
    paint: 'Marina Blue',
    color: '#1765a6',
    model: '/models/trackday/xcent.glb',
  },
  {
    id: 'venue',
    name: '2023 Hyundai Venue S(O) 1.0 Turbo DCT',
    paint: 'Dark Blue Grey',
    color: '#344453',
    model: '/models/trackday/venue.glb',
  },
]

export const carById = (id) => cars.find((car) => car.id === id)
