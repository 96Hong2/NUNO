Pod::Spec.new do |s|
  s.name           = 'GarmentVision'
  s.version        = '1.0.0'
  s.summary        = '옷 사진을 바로 세워 다시 쓰고, Apple Vision 으로 배경을 지우고 얼굴을 찾는다'
  s.description    = s.summary
  s.author         = 'NUNO'
  s.homepage       = 'https://github.com/96Hong2/NUNO'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '17.0' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.swift_version  = '5.9'
  s.frameworks     = 'Vision', 'CoreImage', 'CoreML', 'ImageIO', 'UniformTypeIdentifiers'

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
end
